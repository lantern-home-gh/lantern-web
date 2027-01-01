// sync.ts: the worker's sync of the linked Immich albums: their photos' details read from Immich and kept as rows, each
// album's links made to match, and photos no linked album holds taken out. No picture is downloaded.

// Only a complete listing decides what leaves: a server that fails while any linked album is read changes nothing, and
// an album is unchosen only when a successful album list lacks it. The pictures are Immich's to send, each time a
// screen asks for one (photos/source.ts, docs/decisions/2166-immich-list-only.md). Photos stored here before that are
// handed over to Immich at the end of a sync that found them there (convert.ts).

import { type Temporal, immichErrorCodeSchema, nowInstant } from "@app/shared";
import { publishChange } from "../changes/notify";
import type { Db, Tx } from "../db";
import { fromInstant, toInstant } from "../db/dates";
import { UnavailableError } from "../errors";
import { removePhotoFiles } from "../files/photos";
import { removeAfterCommit } from "../files/removals";
import type { ImmichAsset, ImmichClient } from "../integrations/immich/client";
import type { Logger } from "../logger";
import { freeAlbumName } from "./albums";
import { checkMayShowPictures, connectedClient, type ImmichDependencies } from "./connection";
import { convertStored } from "./convert";
import { leaveUnlinkedPhotos, lockConnection } from "./leave";
import {
  KNOWN,
  canShow,
  changeIn,
  comesSoon,
  followed,
  hasNewPreview,
  isReplaced,
  newPhoto,
  type KnownPhoto,
} from "./listed";
import { checkPictures } from "./pictures";

/** How often a healthy connection syncs (PHO-1). */
export const IMMICH_SYNC_MINUTES = 15;

/** The longest a failing connection waits before the next try. */
const MAX_BACKOFF_MINUTES = 4 * 60;

/**
 * The wait while Immich is still making a new photo's pictures: under a minute, so the job's next run finds it due
 * however its runs are spaced.
 */
const SOON_SECONDS = 30;

/** The longest video listed as a clip (PHO-7): short clips, not films. */
export const MAX_CLIP_MS = 30_000;

/** How long a claimed sync keeps the next run off: past any listing but a very slow one. */
const CLAIM_MINUTES = 10;

/** Rows written in one statement: an album can hold 50,000 photos, and a statement only so many values. */
const CHUNK = 1000;

/** What a sync reaches outside the database. */
export interface ImmichSyncOptions extends ImmichDependencies {
  /** The environment, for the directory of photos stored here. */
  readonly env?: Readonly<Record<string, string | undefined>>;
  /** The current time; the real one by default. */
  readonly now?: Temporal.Instant;
  readonly logger?: Logger;
}

/** What a sync did. */
export interface ImmichSyncResult {
  /** `missing` while Immich isn't connected; `failed` when a call to Immich failed, recorded for the backoff. */
  readonly outcome: "synced" | "failed" | "missing";
  /** Photos that joined the library. */
  readonly added: number;
  /** Photos that left it. */
  readonly left: number;
}

/** A photo in the linked albums, and the Lantern albums it is in. */
interface Wanted {
  readonly asset: ImmichAsset;
  readonly albumIds: string[];
}

/** What Immich listed: the linked albums' photos, and the linked albums it couldn't be asked about. */
interface Listing {
  readonly wanted: Map<string, Wanted>;
  /** Linked albums a successful album list lacked: deleted in Immich, or no longer shared. They are unchosen. */
  readonly gone: readonly string[];
  /** Linked albums Immich listed but whose photos it then couldn't find: left as they are until a later sync. */
  readonly unread: ReadonlySet<string>;
  /** Each listed album's name in Immich, by its Immich id, which the linked albums' names follow (#684). */
  readonly names: ReadonlyMap<string, string>;
  /** Videos left out for being longer than {@link MAX_CLIP_MS}, or of no known length. */
  readonly skippedVideos: number;
}

/** What applying a listing did. */
interface Applied {
  readonly added: number;
  /** The photos that left. */
  readonly left: readonly string[];
  /** The rows of photos whose file was replaced in Immich, each of which a new row stands in for. */
  readonly replaced: readonly string[];
  /** Whether Immich is probably still making a photo's pictures. */
  readonly soon: boolean;
}

/**
 * Syncs the linked albums now. On success the next sync is due in 15 minutes, or within one while Immich is still
 * making the pictures of a photo added or replaced in the last hour. On a failure, the code is recorded and the next
 * try waits 15 minutes, doubling up to four hours.
 *
 * Before anything changes, one listed photo's thumbnail is asked for ({@link checkMayShowPictures}). A key that lists
 * photos but may not show them would otherwise look healthy in Settings while every picture failed.
 *
 * Network calls: Immich's album list, each linked album's photos (and videos, while Short videos is on), a thumbnail,
 * and then what `checkPictures` and `convertStored` ask. Side effects: linked albums the album list lacks unchosen
 * (deleted softly); `photo` rows added, brought up to date, and restored; photos no linked album holds deleted softly,
 * and the files of those stored here removed; `album_photo` links added and removed; pictures made ready or
 * unavailable, with their notices; stored photos and pictures handed over to Immich; the `immich_server` row's sync
 * state; `photo`, `album`, and `immich` notices.
 *
 * @param db - The database client.
 * @param options - The fetch, secret, environment, time, and logger.
 * @returns What it did.
 * @throws Whatever isn't Immich's failure (a disk or database error), for the job to fail; the claim then lapses.
 */
export async function syncImmich(db: Db, options: ImmichSyncOptions): Promise<ImmichSyncResult> {
  const now = options.now ?? nowInstant();
  const server = await db.immichServer.findUnique({
    where: { singleton: true },
    select: { failures: true, videos: true },
  });
  const missing = { outcome: "missing", added: 0, left: 0 } as const;
  if (server === null) return missing;
  let client: ImmichClient | null;
  let listing: Listing;
  try {
    client = await connectedClient(db, options);
    if (client === null) return missing;
    listing = await readListing(db, client, server.videos);
    await checkMayShowPictures(client, someToCheck(listing.wanted));
  } catch (error) {
    if (!(error instanceof UnavailableError)) throw error;
    const code = immichErrorCodeSchema.catch("immich_unreachable").parse(error.code);
    options.logger?.warn({ code, failures: server.failures + 1 }, "Immich sync failed");
    await recordOutcome(db, { now, code, failures: server.failures + 1 });
    return { outcome: "failed", added: 0, left: 0 };
  }
  await unchooseGone(db, listing.gone, now);
  const { added, left, replaced, soon } = await applyListing(db, listing, now);
  // A photo stored here leaves its files behind, which go once the rows that name them are committed as left.
  await removeAfterCommit(
    db,
    "sync-immich",
    [...left, ...replaced].map((id) => () => removePhotoFiles(id, options.env)),
  );
  await checkPictures(db, client, listing.wanted);
  await convertStored(db, client, listing.wanted, { ...options, now });
  await recordOutcome(db, { now, code: null, soon, skippedVideos: listing.skippedVideos });
  return { outcome: "synced", added, left: left.length };
}

/**
 * The photos to check the key with: three that Immich has pictures of, starting anywhere. One whose file Immich lost
 * fails by itself, and the same few failing at every sync would stop the library from ever changing.
 *
 * @param wanted - The linked albums' photos.
 * @returns Their asset ids; none when Immich has no picture to show yet.
 */
function someToCheck(wanted: Listing["wanted"]): string[] {
  const ids = [...wanted.values()].flatMap(({ asset }) =>
    asset.thumbhash === null ? [] : [asset.id],
  );
  // By chance rather than by the clock: syncs come every 900 seconds, which most small albums' sizes divide.
  const first = Math.floor(Math.random() * ids.length);
  return [...ids.slice(first), ...ids.slice(0, first)].slice(0, 3);
}

/**
 * Syncs Immich if its sync is due. It is claimed first by moving the next sync ten minutes ahead and noting its start
 * in one statement, so a slow run overlapping the next minute's never syncs twice at once; the sync then sets the real
 * next time. A claim also needs no sync under way (one started within its claim's ten minutes): Sync now or a newly
 * chosen album brings the next sync forward even mid-run, and a second sync at once would add the same new
 * photos twice (#688). The run's end then keeps that earlier time, so the sync asked for follows at the next minute.
 *
 * @param db - The database client.
 * @param options - As for {@link syncImmich}.
 * @returns What the sync did, or null when none was due.
 * @throws As {@link syncImmich}. Network calls and side effects: as {@link syncImmich}.
 */
export async function syncDueImmich(
  db: Db,
  options: ImmichSyncOptions,
): Promise<ImmichSyncResult | null> {
  const now = options.now ?? nowInstant();
  const claimed = await db.$queryRaw<{ id: string }[]>`
    UPDATE immich_server
    SET next_sync_at = ${fromInstant(now.add({ minutes: CLAIM_MINUTES }))}, sync_started_at = ${fromInstant(now)}
    WHERE singleton AND next_sync_at <= ${fromInstant(now)}
      AND (sync_started_at IS NULL OR sync_started_at <= ${fromInstant(now.subtract({ minutes: CLAIM_MINUTES }))})
    RETURNING id`;
  if (claimed.length === 0) return null;
  return syncImmich(db, { ...options, now });
}

/**
 * Reads every linked album's photos from Immich. A linked album the album list lacks (deleted in Immich, or no longer
 * shared with the key's user) is gone; one listed whose photos Immich then can't find is unread, and stays as it is.
 * With videos, each album's short videos are read too, and the longer ones counted, not listed (PHO-7).
 *
 * @param db - The database client.
 * @param client - The Immich client.
 * @param videos - Whether Short videos is on.
 * @returns The linked albums' photos, by Immich asset id, the gone and unread albums, and the videos left out.
 * @throws UnavailableError when any call fails, before anything is changed.
 */
async function readListing(db: Db, client: ImmichClient, videos: boolean): Promise<Listing> {
  const linked = await db.album.findMany({
    where: { immichAlbumId: { not: null }, deletedAt: null },
    orderBy: { id: "asc" },
    select: { id: true, immichAlbumId: true },
  });
  // Asked even with no album linked, so the status shows whether the server answers. Only this answer, a successful
  // one, can unchoose an album: a failure or a refused key throws before anything changes (PHO-1).
  const albums = await client.albums();
  const remote = new Set(albums.map((album) => album.id));
  const names = new Map(albums.map((album) => [album.id, album.name]));
  const wanted = new Map<string, Wanted>();
  const gone: string[] = [];
  const unread = new Set<string>();
  const skipped = new Set<string>();
  for (const album of linked) {
    if (album.immichAlbumId === null || !remote.has(album.immichAlbumId)) {
      gone.push(album.id);
      continue;
    }
    let assets: ImmichAsset[];
    try {
      assets = await client.albumAssets(album.immichAlbumId, { videos });
    } catch (error) {
      // Deleted in Immich since the album list was read: the next sync's list says so.
      if (!(error instanceof UnavailableError) || error.code !== "immich_not_found") throw error;
      unread.add(album.id);
      continue;
    }
    for (const asset of assets) {
      // A long video, or one Immich hasn't measured, isn't a clip: left out, and counted for Settings (PHO-7).
      if (asset.kind === "video" && (asset.durationMs === null || asset.durationMs > MAX_CLIP_MS)) {
        skipped.add(asset.id);
        continue;
      }
      const entry = wanted.get(asset.id);
      if (entry === undefined) wanted.set(asset.id, { asset, albumIds: [album.id] });
      else entry.albumIds.push(album.id);
    }
  }
  return { wanted, gone, unread, names, skippedVideos: skipped.size };
}

/**
 * Unchooses the linked albums Immich's album list lacked, as an admin unchoosing them would: deleted softly, so
 * choosing one again revives it. Their photos leave in the listing's transaction, which runs next.
 *
 * Side effects: sets `deleted_at` on the albums under the connection's update lock; `album` and `immich` notices.
 *
 * @param db - The database client.
 * @param gone - The albums.
 * @param now - The sync's time.
 */
async function unchooseGone(db: Db, gone: readonly string[], now: Temporal.Instant): Promise<void> {
  if (gone.length === 0) return;
  await db.$transaction(async (tx) => {
    if ((await lockConnection(tx, "update")) === null) return;
    const { count } = await tx.album.updateMany({
      where: { id: { in: [...gone] }, deletedAt: null },
      data: { deletedAt: fromInstant(now) },
    });
    if (count > 0) await publishChange(tx, ["album", "immich"], [...gone]);
  });
}

/**
 * Makes the library match the listing, in one transaction: new photos added and ones in an album again restored, each
 * known photo brought up to date with its album links, and the photos no linked album holds taken out. An unread
 * album's links stay as they are.
 *
 * A photo waits, and nothing of it shows, until Immich has its pictures (`canShow`). A known photo never leaves or
 * stops showing for that. One whose file was replaced in Immich gets a new row once the new preview is there
 * (`hasNewPreview`), since browsers and the service worker keep a media address's picture for good (#684).
 *
 * Side effects: writes `photo`, `album`, and `album_photo` rows; `photo` and `album` notices for what a screen shows.
 *
 * @param db - The database client.
 * @param listing - The linked albums' photos, and the albums Immich couldn't be asked about.
 * @param now - The sync's time.
 * @returns What it did. The caller removes the files of the photos that left once this has committed.
 */
async function applyListing(db: Db, listing: Listing, now: Temporal.Instant): Promise<Applied> {
  const { wanted, unread } = listing;
  return db.$transaction(
    async (tx) => {
      // Disconnected since the listing: disconnecting took every photo out.
      if ((await lockConnection(tx, "share")) === null) {
        return { added: 0, left: [], replaced: [], soon: false };
      }
      // Albums unlinked since the listing are left alone; the lock keeps the rest linked until this commits.
      const linked = await tx.album.findMany({
        where: { immichAlbumId: { not: null }, deletedAt: null },
        select: { id: true, name: true, immichAlbumId: true },
      });
      await followNames(tx, linked, listing.names);
      const live = new Set(linked.map((album) => album.id));
      const albumsOf = (assetId: string | null) =>
        wanted.get(assetId ?? "")?.albumIds.filter((id) => live.has(id)) ?? [];
      const known: KnownPhoto[] = await tx.photo.findMany({
        where: { source: "immich", deletedAt: null },
        select: KNOWN,
      });
      const held = new Set(known.map((photo) => photo.sourceRef));
      const absent = [...wanted.values()]
        .map(({ asset }) => asset)
        .filter((asset) => !held.has(asset.id) && albumsOf(asset.id).length > 0);
      const waiting = absent.filter((asset) => !canShow(asset, now));
      const arriving = absent.filter((asset) => canShow(asset, now));
      const back = await revive(tx, new Set(arriving.map((asset) => asset.id)));
      const revived = new Set(back.map((photo) => photo.sourceRef));
      const fresh = arriving.filter((asset) => !revived.has(asset.id)).map(newPhoto);

      let added = fresh.length;
      const replaced: string[] = [];
      const updated: KnownPhoto[] = [];
      const staying: KnownPhoto[] = [];
      const changed = new Set<string>();
      for (const photo of [...known, ...back]) {
        const asset = wanted.get(photo.sourceRef ?? "")?.asset;
        // A hidden photo is shown to nobody again, so it only keeps its albums (#1209).
        if (asset === undefined || photo.hidden || albumsOf(photo.sourceRef).length === 0) {
          staying.push(photo);
          continue;
        }
        const isBack = revived.has(photo.sourceRef);
        const isSwapped = isReplaced(photo, asset);
        if (isSwapped && hasNewPreview(photo, asset, now)) {
          // The update takes the row's lock, as hiding does, and looks at it again once it has it. A hide that got in
          // first stands, and one that comes after finds the row gone, so the screen shows the new one to hide.
          const { count } = await tx.photo.updateMany({
            where: { id: photo.id, hidden: false, deletedAt: null },
            data: { deletedAt: fromInstant(now) },
          });
          if (count === 0) {
            staying.push(photo);
            continue;
          }
          if (isBack) added += 1;
          fresh.push(newPhoto(asset));
          replaced.push(photo.id);
          changed.add(photo.id);
          continue;
        }
        staying.push(photo);
        if (isSwapped) waiting.push(asset);
        // One that failed to download before #2166 is Immich's to show, once Immich can. One without a checksum was
        // usually made for a replaced file and never downloaded, so the preview Immich has may still be the old file's.
        const isReady =
          photo.sourceChecksum === null ? hasNewPreview(photo, asset, now) : canShow(asset, now);
        if (photo.status === "failed" && !isReady) {
          waiting.push(asset);
          continue;
        }
        const next = followed(photo, asset, { back: isBack, oldPreview: isSwapped });
        const change = changeIn(photo, next);
        if (isBack || photo.status === "failed") added += 1;
        if (isBack || change === "seen") changed.add(photo.id);
        if (isBack || change !== null) updated.push(next);
      }
      await saveFollowed(tx, updated);
      for (const rows of chunksOf(fresh)) await tx.photo.createMany({ data: rows });

      const links = fresh.flatMap((photo) =>
        albumsOf(photo.sourceRef).map((albumId) => ({ albumId, photoId: photo.id })),
      );
      for (const photo of fresh) changed.add(photo.id);
      for (const photo of staying) {
        const keep = new Set(albumsOf(photo.sourceRef));
        const has = new Set(photo.albums.map((link) => link.albumId));
        // An unread album's links stay: Immich couldn't say what it holds.
        const drop = [...has].filter((id) => live.has(id) && !unread.has(id) && !keep.has(id));
        const add = [...keep].filter((id) => !has.has(id));
        if (drop.length > 0) {
          await tx.albumPhoto.deleteMany({ where: { photoId: photo.id, albumId: { in: drop } } });
        }
        links.push(...add.map((albumId) => ({ albumId, photoId: photo.id })));
        if (drop.length > 0 || add.length > 0) changed.add(photo.id);
      }
      for (const rows of chunksOf(links)) {
        await tx.albumPhoto.createMany({ data: rows, skipDuplicates: true });
      }
      const left = await leaveUnlinkedPhotos(tx, now);
      for (const id of left) changed.add(id);
      if (changed.size > 0) await publishChange(tx, ["photo", "album"], [...changed]);
      return { added, left, replaced, soon: waiting.some((asset) => comesSoon(asset, now)) };
    },
    // NOTE: past Prisma's 5-second default, and within the claim: a first sync writes every photo's row here. 40,000
    // take 15 seconds on a fast machine, and one that ran out of time on a slow one would never get further.
    { timeout: 5 * 60_000 },
  );
}

/**
 * Gives each linked album its name in Immich, cut to fit, with " (2)" after one another album has (#684).
 *
 * Side effects: renames `album` rows; an `album` notice.
 *
 * @param tx - The transaction.
 * @param linked - The linked albums.
 * @param names - Each listed album's name, by its Immich id.
 */
async function followNames(
  tx: Tx,
  linked: readonly { id: string; name: string; immichAlbumId: string | null }[],
  names: Listing["names"],
): Promise<void> {
  const renamed: string[] = [];
  for (const album of linked) {
    const wanted = names.get(album.immichAlbumId ?? "");
    if (wanted === undefined) continue;
    const name = await freeAlbumName(tx, wanted, album.id);
    if (name === album.name) continue;
    await tx.album.update({ where: { id: album.id }, data: { name } });
    renamed.push(album.id);
  }
  if (renamed.length > 0) await publishChange(tx, ["album"], renamed);
}

/**
 * Restores photos that left and are in a linked album again: one put back in its album in Immich, or whose album was
 * chosen again. The row comes back, so a hidden one stays hidden (PHO-4). A hidden photo's row is kept however long ago
 * it left (the purge never takes one); any other's goes 30 days on, and its asset then comes back as a new photo.
 *
 * Side effects: clears `deleted_at` on those photos. The caller says that Immich has them, links them to their albums,
 * and publishes the notice.
 *
 * @param tx - The transaction.
 * @param assetIds - The Immich photos the library doesn't hold and can show.
 * @returns The photos restored.
 */
async function revive(tx: Tx, assetIds: ReadonlySet<string>): Promise<KnownPhoto[]> {
  if (assetIds.size === 0) return [];
  // Read without the ids, which can run to an album's thousands: every photo that left and is still kept.
  const left = await tx.photo.findMany({
    where: { source: "immich", deletedAt: { not: null } },
    // An asset can have several rows, one for each time its file was replaced: the last to leave returns. A hidden one
    // goes before any other, whatever a server's clock said as each left, so it's never shown again.
    orderBy: [{ hidden: "desc" }, { deletedAt: "desc" }],
    select: KNOWN,
  });
  const back = new Map<string, KnownPhoto>();
  for (const photo of left) {
    const assetId = photo.sourceRef ?? "";
    if (assetIds.has(assetId) && !back.has(assetId)) back.set(assetId, photo);
  }
  const photos = [...back.values()];
  for (const rows of chunksOf(photos)) {
    await tx.photo.updateMany({
      where: { id: { in: rows.map((photo) => photo.id) } },
      data: { deletedAt: null },
    });
  }
  return photos;
}

/**
 * Writes known photos' rows as the listing leaves them. The first sync after an upgrade may write every photo's, so
 * it's a statement for a thousand rather than one each.
 *
 * Side effects: updates the `photo` rows; a photo's place in the library follows when it was taken.
 *
 * @param tx - The transaction.
 * @param photos - The rows.
 */
async function saveFollowed(tx: Tx, photos: readonly KnownPhoto[]): Promise<void> {
  for (const rows of chunksOf(photos)) {
    await tx.$executeRaw`
      UPDATE photo SET
        storage = n."storage", status = n."status", error = n."error", kind = n."kind",
        duration_ms = n."durationMs", width = n."width", height = n."height",
        display_size = n."displaySize", bytes = n."bytes", caption = n."caption",
        taken_at = n."takenAt", sorted_at = n."takenAt",
        source_checksum = n."sourceChecksum", source_thumbhash = n."sourceThumbhash", updated_at = now()
      FROM jsonb_to_recordset(${JSON.stringify(rows)}::jsonb) AS n(
        "id" uuid, "storage" photo_storage, "status" photo_status, "error" text, "kind" photo_kind,
        "durationMs" int, "width" int, "height" int, "displaySize" int, "bytes" int, "caption" text,
        "takenAt" timestamptz, "sourceChecksum" text, "sourceThumbhash" text)
      WHERE photo.id = n."id"`;
  }
}

/**
 * Cuts rows into the pieces a statement takes.
 *
 * @param rows - The rows.
 * @returns They, a thousand at a time.
 */
function chunksOf<T>(rows: readonly T[]): T[][] {
  return Array.from({ length: Math.ceil(rows.length / CHUNK) }, (_, index) =>
    rows.slice(index * CHUNK, (index + 1) * CHUNK),
  );
}

/** How a sync ended: with Immich's failure, or well. */
type Ending = { readonly now: Temporal.Instant } & (
  | {
      readonly code: string;
      /** The failures in a row, with this one. */
      readonly failures: number;
    }
  | {
      readonly code: null;
      /** Whether Immich is probably still making a photo's pictures. */
      readonly soon: boolean;
      /** How many videos the listing left out as too long (PHO-7). */
      readonly skippedVideos: number;
    }
);

/**
 * Records how a sync ended, and that none is under way. A success clears the error, and the next sync is in 15 minutes,
 * within one while a photo's pictures are on their way, or when one was asked for during this one. A failure records
 * its code, and the next try is 15 minutes on, doubling with each failure in a row up to four hours, so a server down
 * for a while costs few requests and is synced within hours of returning.
 *
 * @param db - The database client.
 * @param ending - How it ended, and the sync's time.
 */
async function recordOutcome(db: Db, ending: Ending): Promise<void> {
  const { now } = ending;
  let next = now.add(
    ending.code === null && ending.soon
      ? { seconds: SOON_SECONDS }
      : { minutes: IMMICH_SYNC_MINUTES },
  );
  if (ending.code !== null) {
    next = now.add({
      minutes: Math.min(MAX_BACKOFF_MINUTES, IMMICH_SYNC_MINUTES * 2 ** (ending.failures - 1)),
    });
  }
  await db.$transaction(async (tx) => {
    const [row] = await tx.$queryRaw<{ next_sync_at: Date; sync_started_at: Date | null }[]>`
      SELECT next_sync_at, sync_started_at FROM immich_server WHERE singleton FOR UPDATE`;
    if (row === undefined) return;
    // A sync asked for while this one ran (Sync now, a newly chosen album) moved the next sync before the claim's end:
    // that time stands, so the sync asked for runs at the next minute rather than in 15.
    const asked =
      row.sync_started_at !== null &&
      toInstant(row.next_sync_at).epochMilliseconds <
        toInstant(row.sync_started_at).add({ minutes: CLAIM_MINUTES }).epochMilliseconds;
    await tx.immichServer.update({
      where: { singleton: true },
      data: {
        nextSyncAt: asked ? row.next_sync_at : fromInstant(next),
        syncStartedAt: null,
        errorCode: ending.code,
        ...(ending.code === null
          ? { failures: 0, lastSyncedAt: fromInstant(now), skippedVideos: ending.skippedVideos }
          : { failures: ending.failures }),
      },
    });
    // Settings shows the last sync and its error, and "Syncing…" until a run asked for ends.
    await publishChange(tx, ["immich"]);
  });
}
