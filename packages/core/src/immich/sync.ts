// sync.ts: the worker's sync of the linked Immich albums: their photos read from Immich, new ones downloaded and
// rendered, each album's links made to match, and photos no linked album holds taken out.

// Only a complete listing decides what leaves: a server that fails while any linked album is read changes nothing, so
// the photos keep showing while it is down, and an album is unchosen only when a successful album list lacks it.
// Downloads come after, one photo at a time, each committed as it is made, for a few minutes per run; the next minute's
// run takes the rest (docs/decisions/604-immich-sync.md).

import { stat } from "node:fs/promises";
import {
  MAX_PHOTO_BYTES,
  type Temporal,
  immichErrorCodeSchema,
  mediaKey,
  nowInstant,
} from "@app/shared";
import { publishChange } from "../changes/notify";
import type { Db, Tx } from "../db";
import { fromInstant, toInstant } from "../db/dates";
import { UnavailableError } from "../errors";
import { removePhotoFiles, resolvePhotoPath, writePhotoFiles } from "../files/photos";
import type { Prisma } from "../generated/prisma/client";
import { uuidv7 } from "../ids";
import { renderPhoto, type RenderedPhoto } from "../images/photo";
import { MAX_INPUT_PIXELS, UnreadableImageError, type UnreadableReason } from "../images/process";
import { MAX_CLIP_BYTES, type ImmichAsset, type ImmichClient } from "../integrations/immich/client";
import type { Logger } from "../logger";
import { BodyTooLargeError } from "../net/read-body";
import { displayRenditionSize } from "../photos/display-size";
import { recordServerError } from "../reports/outbox";
import { freeAlbumName } from "./albums";
import { connectedClient, type ImmichDependencies } from "./connection";
import { leaveUnlinkedPhotos, lockConnection } from "./leave";
import { checkPictures } from "./pictures";

/** How often a healthy connection syncs (PHO-1). */
export const IMMICH_SYNC_MINUTES = 15;

/** The longest a failing connection waits before the next try. */
const MAX_BACKOFF_MINUTES = 4 * 60;

/** How long one run downloads before it leaves the rest to the next minute's run. */
const DOWNLOAD_BUDGET_MS = 4 * 60_000;

/** The longest video kept as a clip (PHO-7): short clips, not films. */
export const MAX_CLIP_MS = 30_000;

/** How long a claimed sync keeps the next run off: past the budget and one more photo's download and rendering. */
const CLAIM_MINUTES = 10;

/**
 * The originals Lantern reads itself (`renderPhoto`); any other, such as a camera's raw file, comes as Immich's
 * preview.
 */
const READABLE_ORIGINALS = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
  "image/avif",
  "image/heic",
  "image/heif",
]);

/** The error kept on a photo whose original Immich couldn't send; it is tried again at each sync. */
const UNAVAILABLE = "unavailable";

/**
 * The error kept on a row waiting to be downloaded since it came back, its file was replaced in Immich, or its files
 * went from the data directory. Not tried yet, it counts as a new photo does, so the sync comes again at once while any
 * wait (#1359); one marked `unavailable` would wait 15 minutes between runs, and a large album chosen again would come
 * back over hours.
 */
const WAITING = "waiting";

/** The longest caption kept, in characters (code points), as the column counts them. */
const MAX_CAPTION = 500;

/** What the sync reads of a photo it holds: enough to link it, and to see what changed in Immich (#684). */
const KNOWN = {
  id: true,
  sourceRef: true,
  status: true,
  error: true,
  caption: true,
  takenAt: true,
  sourceChecksum: true,
  hidden: true,
  albums: { select: { albumId: true } },
} as const satisfies Prisma.PhotoSelect;

/** A failed photo's error once its preview was tried too and failed: never tried again (#684). */
const PREVIEW_FAILED = "preview_failed";

/** What a sync reaches outside the database. */
export interface ImmichSyncOptions extends ImmichDependencies {
  /** The HEIC decoding thread's script (`decodeHeic`). */
  readonly heicThread: URL;
  /** The environment, for the photo directory. */
  readonly env?: Readonly<Record<string, string | undefined>>;
  /** The current time; the real one by default. */
  readonly now?: Temporal.Instant;
  /** How long the run may download, in milliseconds; it always takes at least one photo. */
  readonly budgetMs?: number;
  readonly logger?: Logger;
}

/** A run's options: the sync's, the display rendition's size, when its downloads started, and its time. */
interface RunOptions extends ImmichSyncOptions {
  readonly displaySize: number;
  readonly started: number;
  readonly now: Temporal.Instant;
}

/**
 * Whether a run has used its download budget, which new photos and photos made larger share.
 *
 * @param options - The run's options.
 * @returns True once the budget is spent.
 */
function overBudget(options: RunOptions): boolean {
  return performance.now() - options.started > (options.budgetMs ?? DOWNLOAD_BUDGET_MS);
}

/** What a sync did. */
export interface ImmichSyncResult {
  /** `missing` while Immich isn't connected; `failed` when a call to Immich failed, recorded for the backoff. */
  readonly outcome: "synced" | "failed" | "missing";
  /** Photos that joined the library ready to show. */
  readonly added: number;
  /** Photos that left it. */
  readonly left: number;
  /** Photos not tried yet (new, back in an album, replaced in Immich, or files gone), for the next minute's run. */
  readonly remaining: number;
  /** Photos made again, larger, for a larger display than they were made for (#664). */
  readonly enlarged: number;
  /** Photos still to make larger, for the next minute's run. */
  readonly larger: number;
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

/**
 * A photo to download: a new one, or one whose row waits for its files (`photoId`): it came back, its file was replaced
 * in Immich, its files went from the data directory, or its original Immich couldn't send before. `previewOnly` tries
 * Immich's preview alone, once, for a photo whose original couldn't be read (#684).
 */
interface Download extends Wanted {
  readonly photoId: string | null;
  /** The error its row waits under (`WAITING`, `UNAVAILABLE`, or `corrupt`); null for a new photo. */
  readonly waitingAs: string | null;
  readonly previewOnly?: boolean;
}

/** Why a downloaded photo can't be shown: it can't be read, or Immich couldn't send it. */
type DownloadFailure = UnreadableReason | typeof UNAVAILABLE;

/** A downloaded photo's renditions, and a video's clip beside its poster's (PHO-7). */
type RenderedAsset = RenderedPhoto & { readonly clip?: Uint8Array };

/**
 * Syncs the linked albums now. On success the next sync is due in 15 minutes, or at once while photos never tried
 * remain to download (`remaining`) or photos to make larger; on a failure, the code is recorded and the next try
 * waits 15 minutes, doubling up to four hours. New photos come first; the budget left over makes photos larger for a
 * larger display (#664). A photo whose files are gone from the data directory is downloaded again (#2056). Avatars and
 * other pictures Immich has are checked before the downloads (`checkPictures`).
 *
 * Network calls: Immich's album list, each linked album's photos (and videos, while Short videos is on), the thumbnail
 * of each picture's photo no linked album holds, each new photo's original or preview, each new clip's preview and
 * playback encoding, each photo made larger's again, and Immich's version after a failed download or a picture not
 * found. Side effects: linked albums the album list lacks unchosen (deleted softly); photos made larger replaced by a
 * new row with their files, the old row deleted softly and its files removed;
 * `photo` rows added (ready, or failed with why) with their files under `photos/<id>/`; photos no linked album holds
 * deleted softly with their files removed, and ones back in an album restored and downloaded again; `album_photo`
 * links added and removed; pictures made ready or unavailable, with their notices; the `immich_server` row's sync
 * state; `photo`, `album`, and `immich` notices; a warning and a server error report when photos' files were gone.
 *
 * @param db - The database client.
 * @param options - The fetch, secret, HEIC thread, environment, time, budget, and logger.
 * @returns What it did.
 * @throws Whatever isn't Immich's failure (a disk or database error), for the job to fail; the claim then lapses.
 */
export async function syncImmich(db: Db, options: ImmichSyncOptions): Promise<ImmichSyncResult> {
  const now = options.now ?? nowInstant();
  const server = await db.immichServer.findUnique({
    where: { singleton: true },
    select: { failures: true, errorCode: true, videos: true },
  });
  const nothing = { added: 0, left: 0, remaining: 0, enlarged: 0, larger: 0 } as const;
  const missing = { outcome: "missing", ...nothing } as const;
  if (server === null) return missing;
  // Known once the listing is read; a failure before then leaves the last count standing.
  let skipped: number | null = null;
  const finish = async (
    failure: UnavailableError | null,
    done: Omit<ImmichSyncResult, "outcome">,
  ) => {
    let code: string | null = null;
    if (failure !== null) {
      code = immichErrorCodeSchema.catch("immich_unreachable").parse(failure.code);
      options.logger?.warn({ code, failures: server.failures + 1, ...done }, "Immich sync failed");
    }
    await recordOutcome(db, server, code, now, done.remaining > 0 || done.larger > 0, skipped);
    return { outcome: code === null ? "synced" : "failed", ...done } as const;
  };
  let listed: {
    client: ImmichClient;
    wanted: Listing["wanted"];
    todo: Download[];
    left: string[];
    replaced: string[];
    refetching: number;
  } | null;
  try {
    const client = await connectedClient(db, options);
    if (client === null) {
      listed = null;
    } else {
      const listing = await readListing(db, client, server.videos);
      skipped = listing.skippedVideos;
      await unchooseGone(db, listing.gone, now);
      const lost = await photosWithLostFiles(db, options.env);
      listed = { client, wanted: listing.wanted, ...(await applyListing(db, listing, lost, now)) };
    }
  } catch (error) {
    if (!(error instanceof UnavailableError)) throw error;
    return finish(error, nothing);
  }
  if (listed === null) return missing;
  if (listed.refetching > 0) await reportLostFiles(db, listed.refetching, options.logger);
  // Files go once the rows that name them are committed as left: a revival downloads them again (PHO-1).
  for (const id of [...listed.left, ...listed.replaced]) await removePhotoFiles(id, options.env);
  await checkPictures(db, listed.client, listed.wanted);
  const displaySize = await displayRenditionSize(db);
  const run = { ...options, displaySize, started: performance.now(), now };
  const { added, remaining, failure } = await download(db, listed.client, listed.todo, run);
  const left = listed.left.length;
  if (failure !== null || remaining > 0) {
    // Out of time, or Immich failed: no photo is made larger this run, though some may wait.
    return finish(failure, { added, left, remaining, enlarged: 0, larger: 0 });
  }
  const larger = await enlargePhotos(db, listed.client, listed.wanted, run);
  return finish(larger.failure, { added, left, remaining, ...larger.done });
}

/**
 * Syncs Immich if its sync is due. It is claimed first by moving the next sync ten minutes ahead and noting its start
 * in one statement, so a slow run overlapping the next minute's never syncs twice at once; the sync then sets the real
 * next time. A claim also needs no sync under way (one started within its claim's ten minutes): Sync now or a newly
 * chosen album brings the next sync forward even mid-run, and a second sync at once would download the same new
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
 * The synced photos with a file gone from the data directory, as after a restore without `photos/` or onto a new data
 * volume (docs/guide/restore.md). Their rows still say `ready`, so nothing else would download them again.
 *
 * Only a file that isn't there counts. Any other error stops the sync, so a data directory Lantern can't read never
 * sets off downloads.
 *
 * @param db - The database client.
 * @param env - The environment, for the photo directory.
 * @returns Their ids.
 * @throws Error when a file can't be checked for any reason but its absence.
 */
async function photosWithLostFiles(
  db: Db,
  env: ImmichSyncOptions["env"],
): Promise<ReadonlySet<string>> {
  const ready = await db.photo.findMany({
    where: { source: "immich", status: "ready", deletedAt: null, hidden: false },
    select: { id: true, kind: true, displayKey: true, thumbKey: true },
  });
  const lost = new Set<string>();
  for (const photo of ready) {
    const clip = photo.kind === "video" ? [mediaKey(photo.id, "clip", "mp4")] : [];
    for (const key of [photo.displayKey, photo.thumbKey, ...clip]) {
      try {
        await stat(resolvePhotoPath(key, env));
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
        lost.add(photo.id);
        break;
      }
    }
  }
  return lost;
}

/**
 * Says that synced photos' files had gone from the data directory. Downloading them again would otherwise hide it, and
 * a data directory that loses files is worth knowing about.
 *
 * Side effects: a warning in the log, and a server error report while the household sends them.
 *
 * @param db - The database client.
 * @param count - How many photos.
 * @param logger - The job's logger.
 */
async function reportLostFiles(db: Db, count: number, logger?: Logger): Promise<void> {
  logger?.warn({ photos: count }, "Photos' files are missing, downloading them again");
  const error = new Error("Files of synced photos were missing from the data directory");
  error.name = "MissingPhotoFiles";
  await recordServerError(() => db, error, "sync-immich");
}

/**
 * Makes the library match the listing, in one transaction: photos that left and are wanted again restored, listed ones
 * whose files are gone marked to be downloaded again, each known photo's album links, and the photos no linked album
 * holds taken out. New and restored photos are returned for downloading, not added here. An unread album's links stay
 * as they are.
 *
 * @param db - The database client.
 * @param listing - The linked albums' photos, and the albums Immich couldn't be asked about.
 * @param lost - The ready photos with a file gone from the data directory.
 * @param now - The sync's time.
 * @returns The photos to download, new ones first, then those back, replaced, or lost, then those to try again (least
 *   lately tried first), the photos that left, whose files the caller removes once this has committed, and how many
 *   lost ones it marked.
 */
async function applyListing(
  db: Db,
  listing: Listing,
  lost: ReadonlySet<string>,
  now: Temporal.Instant,
): Promise<{ todo: Download[]; left: string[]; replaced: string[]; refetching: number }> {
  const { wanted, unread } = listing;
  return db.$transaction(
    async (tx) => {
      // Disconnected since the listing: disconnecting took every photo out.
      if ((await lockConnection(tx, "share")) === null) {
        return { todo: [], left: [], replaced: [], refetching: 0 };
      }
      // Albums unlinked since the listing are left alone; the lock keeps the rest linked until this commits.
      const linked = await tx.album.findMany({
        where: { immichAlbumId: { not: null }, deletedAt: null },
        select: { id: true, name: true, immichAlbumId: true },
      });
      // A linked album's name follows Immich's, cut to fit, with " (2)" after one another album has (#684).
      const renamed: string[] = [];
      for (const album of linked) {
        const wantedName = listing.names.get(album.immichAlbumId ?? "");
        if (wantedName === undefined) continue;
        const name = await freeAlbumName(tx, wantedName, album.id);
        if (name === album.name) continue;
        await tx.album.update({ where: { id: album.id }, data: { name } });
        renamed.push(album.id);
      }
      if (renamed.length > 0) await publishChange(tx, ["album"], renamed);
      const live = new Set(linked.map((album) => album.id));
      const inLive = (entry: Wanted | undefined) =>
        entry?.albumIds.filter((id) => live.has(id)) ?? [];
      const known = await tx.photo.findMany({
        where: { source: "immich", deletedAt: null },
        orderBy: { updatedAt: "asc" },
        select: KNOWN,
      });
      const knownAssets = new Set(known.map((photo) => photo.sourceRef));
      const missing = new Set(
        [...wanted.values()]
          .filter((entry) => !knownAssets.has(entry.asset.id) && inLive(entry).length > 0)
          .map((entry) => entry.asset.id),
      );
      const back = await revive(tx, missing);
      known.push(...back);
      const changed = new Set(back.map((photo) => photo.id));
      for (const photo of back) missing.delete(photo.sourceRef ?? "");
      // Changes in Immich (#684). A replaced file comes again under a new id, since browsers and the service worker keep
      // a media key's files for good: the old row leaves now and its files after the commit, and the new one waits for
      // its download. A hidden photo's file isn't replaced, since it's never downloaded again (#1209). A caption or a
      // date follows Immich's.
      const replaced: string[] = [];
      for (const [index, photo] of known.entries()) {
        const entry = wanted.get(photo.sourceRef ?? "");
        if (entry === undefined || inLive(entry).length === 0) continue;
        const { asset } = entry;
        const caption = captionOf(asset);
        const takenAt = fromInstant(asset.takenAt);
        if (
          !photo.hidden &&
          photo.status === "ready" &&
          photo.sourceChecksum !== null &&
          photo.sourceChecksum !== asset.checksum
        ) {
          const id = uuidv7();
          await tx.photo.create({
            data: {
              id,
              source: "immich",
              sourceRef: asset.id,
              displayKey: mediaKey(id, "display", "webp"),
              thumbKey: mediaKey(id, "thumb", "webp"),
              caption,
              takenAt,
              sortedAt: takenAt,
              status: "failed",
              error: WAITING,
            },
          });
          await tx.photo.update({ where: { id: photo.id }, data: { deletedAt: fromInstant(now) } });
          replaced.push(photo.id);
          changed.add(photo.id);
          known[index] = { ...photo, id, status: "failed", error: WAITING, albums: [] };
        } else if (
          caption !== photo.caption ||
          photo.takenAt === null ||
          toInstant(photo.takenAt).epochMilliseconds !== asset.takenAt.epochMilliseconds
        ) {
          await tx.photo.update({
            where: { id: photo.id },
            data: { caption, takenAt, sortedAt: takenAt },
          });
          changed.add(photo.id);
        }
      }
      // A photo whose files are gone is downloaded again under the same id, so its albums, and any copy a browser kept,
      // still match (#2056). Only one Immich still lists can be, and a replaced file's new row is waiting already.
      const refetching: string[] = [];
      for (const [index, photo] of known.entries()) {
        if (!lost.has(photo.id) || photo.hidden || photo.status !== "ready") continue;
        if (inLive(wanted.get(photo.sourceRef ?? "")).length === 0) continue;
        known[index] = { ...photo, status: "failed", error: WAITING };
        refetching.push(photo.id);
        changed.add(photo.id);
      }
      if (refetching.length > 0) {
        await tx.photo.updateMany({
          where: { id: { in: refetching } },
          data: { status: "failed", error: WAITING },
        });
      }
      const toDownload = (
        assetId: string,
        row: { id: string; error: string } | null,
      ): Download[] => {
        const entry = wanted.get(assetId);
        const albumIds = inLive(entry);
        return entry === undefined || albumIds.length === 0
          ? []
          : [
              {
                asset: entry.asset,
                albumIds,
                photoId: row?.id ?? null,
                waitingAs: row?.error ?? null,
              },
            ];
      };
      // A hidden photo is never downloaded: hiding deleted its files for good (#1209).
      const shown = known.filter((photo) => !photo.hidden);
      const failedWith = (error: string) =>
        shown
          .filter((photo) => photo.status === "failed" && photo.error === error)
          .flatMap((photo) => toDownload(photo.sourceRef ?? "", { id: photo.id, error }));
      const todo = [
        ...[...missing].flatMap((assetId) => toDownload(assetId, null)),
        ...failedWith(WAITING),
        ...failedWith(UNAVAILABLE),
        // A photo whose original couldn't be read is tried once more, from Immich's preview (#684).
        ...failedWith("corrupt").map((item) => ({ ...item, previewOnly: true })),
      ];
      const links: { albumId: string; photoId: string }[] = [];
      for (const photo of known) {
        const keep = new Set(inLive(wanted.get(photo.sourceRef ?? "")));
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
      if (links.length > 0) await tx.albumPhoto.createMany({ data: links, skipDuplicates: true });
      const left = await leaveUnlinkedPhotos(tx, now);
      for (const id of left) changed.add(id);
      if (changed.size > 0) await publishChange(tx, ["photo", "album"], [...changed]);
      return { todo, left, replaced, refetching: refetching.length };
    },
    // NOTE: past Prisma's 5-second default: a first sync of a large album writes thousands of links here.
    { timeout: 60_000 },
  );
}

/**
 * Restores photos that left and are in a linked album again: one put back in its album in Immich, or whose album was
 * chosen again. The row comes back, so a hidden one stays hidden (PHO-4), as it was, with no files, since it's never
 * downloaded again (#1209). Any other's files went when it left, so it is marked to be downloaded again, as waiting,
 * which counts as new (#1359). A hidden photo's row is kept however long ago it left (the purge never takes one); any
 * other's goes 30 days on, and its asset then comes back as a new photo.
 *
 * Side effects: clears `deleted_at` on those photos and marks those not hidden waiting, for downloading; the caller
 * links them to their albums and publishes the notice.
 *
 * @param tx - The transaction.
 * @param assetIds - The wanted Immich photos the library doesn't hold.
 * @returns The photos restored, as they are now.
 */
async function revive(tx: Tx, assetIds: ReadonlySet<string>) {
  if (assetIds.size === 0) return [];
  // Read without the ids, which can run to an album's thousands: every photo that left and is still kept.
  const left = await tx.photo.findMany({
    where: { source: "immich", deletedAt: { not: null } },
    // An asset can have two rows, from leaving and coming back as new after its first was purged: the newer returns.
    orderBy: { deletedAt: "desc" },
    select: KNOWN,
  });
  const back = new Map<string, (typeof left)[number]>();
  for (const photo of left) {
    const assetId = photo.sourceRef ?? "";
    if (assetIds.has(assetId) && !back.has(assetId)) back.set(assetId, photo);
  }
  const photos = [...back.values()];
  const hidden = photos.filter((photo) => photo.hidden).map((photo) => photo.id);
  const shown = photos.filter((photo) => !photo.hidden).map((photo) => photo.id);
  if (hidden.length > 0) {
    await tx.photo.updateMany({ where: { id: { in: hidden } }, data: { deletedAt: null } });
  }
  if (shown.length > 0) {
    await tx.photo.updateMany({
      where: { id: { in: shown } },
      data: { deletedAt: null, status: "failed", error: WAITING },
    });
  }
  return photos.map((photo) =>
    photo.hidden ? photo : { ...photo, status: "failed" as const, error: WAITING },
  );
}

/**
 * Downloads and saves photos one at a time until the budget runs out, always at least one, or until Immich itself
 * fails; the photos saved so far stay. A photo Immich couldn't send while it still answers is kept as unavailable and
 * tried again at the next sync, after the new ones, so one bad file never holds up the rest.
 *
 * @param db - The database client.
 * @param client - The Immich client.
 * @param todo - The photos to download.
 * @param options - The sync's options, and the display rendition's size.
 * @returns How many were added ready and how many never tried are left for the next run, and Immich's failure, if any.
 */
async function download(
  db: Db,
  client: ImmichClient,
  todo: readonly Download[],
  options: RunOptions,
): Promise<{ added: number; remaining: number; failure: UnavailableError | null }> {
  // Photos tried before wait for the next sync, so they never make it come at once; new and waiting ones do (#1359).
  const waiting = (from: number) =>
    todo.slice(from).filter((item) => item.waitingAs === null || item.waitingAs === WAITING).length;
  let added = 0;
  for (const [index, item] of todo.entries()) {
    if (index > 0 && overBudget(options)) {
      return { added, remaining: waiting(index), failure: null };
    }
    let rendered: RenderedAsset | DownloadFailure | null;
    try {
      rendered = await renderAsset(
        client,
        item.asset,
        options.heicThread,
        options.displaySize,
        item.previewOnly === true,
      );
    } catch (error) {
      if (!(error instanceof UnavailableError)) throw error;
      const failure = await serverFailure(client, error);
      if (failure !== null) return { added, remaining: waiting(index), failure };
      options.logger?.warn(
        { assetId: item.asset.id, code: error.code },
        "Immich can't send a photo",
      );
      rendered = UNAVAILABLE;
    }
    // Deleted in Immich since the listing: the next sync's listing leaves it out.
    if (rendered !== null && (await savePhoto(db, item, rendered, options))) {
      if (typeof rendered !== "string") {
        added += 1;
      } else if (rendered !== UNAVAILABLE) {
        options.logger?.warn({ assetId: item.asset.id, reason: rendered }, "Can't read a photo");
      }
    }
  }
  return { added, remaining: 0, failure: null };
}

/**
 * Makes photos larger for a larger display than they were made for (#664), one at a time, newest first, until the
 * budget runs out or Immich itself fails. A photo qualifies when its display rendition was cut to the size it was made
 * for (its longest edge is that size, so its original is larger) and that size is under the run's. One smaller than its
 * size came from a smaller original, which a larger size wouldn't change, so it is never downloaded again. A hidden
 * photo has no files to make larger (#1209), and one outside the listing (an unread album's) waits until a sync lists
 * it.
 *
 * The original, or the preview as PHO-2 picks, is downloaded again, and the larger photo replaces the old under a new
 * id (`saveLarger`). One Immich can't send now is tried at the next sync. One that can't be read now, or comes out no
 * larger, keeps its renditions and is marked made for this size, so it isn't downloaded again until the size grows.
 *
 * Network calls: each photo's original or preview, and Immich's version after a failed download.
 *
 * @param db - The database client.
 * @param client - The Immich client.
 * @param wanted - The listing's photos, by Immich asset id.
 * @param options - The run's options.
 * @returns How many were made larger and how many wait for the next run, and Immich's failure, if any.
 */
async function enlargePhotos(
  db: Db,
  client: ImmichClient,
  wanted: Listing["wanted"],
  options: RunOptions,
): Promise<{ done: { enlarged: number; larger: number }; failure: UnavailableError | null }> {
  const { displaySize } = options;
  const smaller = await db.photo.findMany({
    where: {
      source: "immich",
      // A clip's poster is Immich's preview whatever the size, so a larger display wouldn't change it.
      kind: "image",
      status: "ready",
      deletedAt: null,
      hidden: false,
      displaySize: { lt: displaySize },
    },
    orderBy: [{ sortedAt: "desc" }, { id: "desc" }],
    select: { id: true, sourceRef: true, width: true, height: true, displaySize: true },
  });
  const todo = smaller.flatMap((photo) => {
    const asset = wanted.get(photo.sourceRef ?? "")?.asset;
    const edge = Math.max(photo.width ?? 0, photo.height ?? 0);
    return asset !== undefined && photo.displaySize !== null && edge >= photo.displaySize
      ? [{ id: photo.id, edge, asset }]
      : [];
  });
  let enlarged = 0;
  for (const [index, photo] of todo.entries()) {
    const stop = (failure: UnavailableError | null) => ({
      done: { enlarged, larger: todo.length - index },
      failure,
    });
    if (overBudget(options)) return stop(null);
    let rendered: RenderedPhoto | UnreadableReason | null;
    try {
      rendered = await renderAsset(client, photo.asset, options.heicThread, displaySize, false);
    } catch (error) {
      if (!(error instanceof UnavailableError)) throw error;
      const failure = await serverFailure(client, error);
      if (failure !== null) return stop(failure);
      options.logger?.warn(
        { assetId: photo.asset.id, code: error.code },
        "Immich can't send a photo",
      );
      continue;
    }
    // Deleted in Immich since the listing: the next sync's listing takes it out.
    if (rendered === null) continue;
    const edge =
      typeof rendered === "string" ? 0 : Math.max(rendered.display.width, rendered.display.height);
    if (edge <= photo.edge) {
      await db.photo.updateMany({
        where: { id: photo.id, deletedAt: null },
        data: { displaySize },
      });
      continue;
    }
    if (typeof rendered !== "string" && (await saveLarger(db, photo.id, rendered, options))) {
      enlarged += 1;
    }
  }
  return { done: { enlarged, larger: 0 }, failure: null };
}

/**
 * Saves a photo made larger under a new id, since browsers and the service worker keep a media key's files for good,
 * as for a file replaced in Immich (#684). The new row has everything the old one had but its renditions: its caption,
 * its dates, and when it was added (so Recently added doesn't take it again), and its album links move over. The old
 * row is deleted softly.
 *
 * Side effects: writes `photos/<new id>/` first; then, in a transaction under the connection's share lock and the old
 * row's lock, creates the row, moves the `album_photo` links, deletes the old row softly, and publishes `photo` and
 * `album` notices; then removes the old files. When the old photo changed meanwhile (it left, was hidden, or was
 * replaced), it saves nothing and removes the new files instead.
 *
 * @param db - The database client.
 * @param oldId - The photo made larger.
 * @param rendered - Its larger renditions.
 * @param options - The run's options: the environment, the size, and the time.
 * @returns Whether it was saved.
 */
async function saveLarger(
  db: Db,
  oldId: string,
  rendered: RenderedPhoto,
  options: RunOptions,
): Promise<boolean> {
  const id = uuidv7();
  const displayKey = mediaKey(id, "display", "webp");
  const thumbKey = mediaKey(id, "thumb", "webp");
  const files = [
    { key: displayKey, bytes: rendered.display.bytes },
    { key: thumbKey, bytes: rendered.thumb.bytes },
  ];
  await writePhotoFiles(id, files, options.env);
  const saved = await db.$transaction(async (tx) => {
    if ((await lockConnection(tx, "share")) === null) return false;
    // Locked, as updatePhoto locks it: a hide that got in first commits before this reads the row, which then counts as
    // changed and isn't swapped; one that comes after waits, finds the row gone, and answers 404, so the screen refetches
    // and shows the larger copy to hide.
    await tx.$queryRaw`SELECT id FROM photo WHERE id = ${oldId}::uuid FOR UPDATE`;
    const old = await tx.photo.findFirst({
      where: { id: oldId, deletedAt: null, status: "ready", hidden: false },
      select: {
        sourceRef: true,
        sourceChecksum: true,
        caption: true,
        takenAt: true,
        sortedAt: true,
        createdAt: true,
      },
    });
    if (old === null) return false;
    await tx.photo.create({
      data: {
        id,
        source: "immich",
        ...old,
        displayKey,
        thumbKey,
        status: "ready",
        width: rendered.display.width,
        height: rendered.display.height,
        displaySize: options.displaySize,
        bytes: rendered.display.bytes.length + rendered.thumb.bytes.length,
      },
    });
    await tx.albumPhoto.updateMany({ where: { photoId: oldId }, data: { photoId: id } });
    await tx.photo.update({ where: { id: oldId }, data: { deletedAt: fromInstant(options.now) } });
    await publishChange(tx, ["photo", "album"], [oldId, id]);
    return true;
  });
  await removePhotoFiles(saved ? oldId : id, options.env);
  return saved;
}

/**
 * A photo's caption: its description in Immich, cut to {@link MAX_CAPTION} by code point. A cut through an emoji's
 * surrogate pair would be stored with a replacement character, never match again, and rewrite the photo with a notice
 * at every sync (#1359).
 *
 * @param asset - The photo, as Immich listed it.
 * @returns The caption, or null for none.
 */
function captionOf(asset: ImmichAsset): string | null {
  return asset.caption === null ? null : Array.from(asset.caption).slice(0, MAX_CAPTION).join("");
}

/**
 * Whether a failed download is Immich's failure rather than the photo's: a key it refuses, or a server that then
 * doesn't answer for its version. Anything else, such as a 5xx for a file Immich can't reach, a proxy's rate limit,
 * or a slow original's timeout, is the photo's alone.
 *
 * Network calls: Immich's version, unless the key was refused.
 *
 * @param client - The Immich client.
 * @param error - Why the download failed.
 * @returns The failure to stop the sync with, or null when Immich still answers.
 */
async function serverFailure(
  client: ImmichClient,
  error: UnavailableError,
): Promise<UnavailableError | null> {
  if (error.code === "immich_unauthorized") return error;
  try {
    await client.version();
    return null;
  } catch (probe) {
    if (!(probe instanceof UnavailableError)) throw probe;
    return probe;
  }
}

/**
 * Whether to download a photo's original, rather than Immich's preview: when Lantern reads its type and it is within
 * the limits on bytes and pixels, as far as Immich reported them (PHO-2). A camera's raw file, an original over 30 MB,
 * or a panorama past 25 megapixels comes as the preview, and is never fetched.
 *
 * @param asset - The photo, as Immich listed it.
 * @returns True to download the original.
 */
export function wantsOriginal(asset: ImmichAsset): boolean {
  if (asset.mimeType === null || !READABLE_ORIGINALS.has(asset.mimeType)) return false;
  if (asset.fileSize !== null && asset.fileSize > MAX_PHOTO_BYTES) return false;
  return (
    asset.width === null || asset.height === null || asset.width * asset.height <= MAX_INPUT_PIXELS
  );
}

/**
 * A photo's renditions, from its original when Lantern should read it (`wantsOriginal`), or else Immich's preview. An
 * original that turns out over the limits, or unreadable, comes again as the preview. The date is Immich's, not the
 * file's.
 *
 * @param client - The Immich client.
 * @param asset - The photo.
 * @param heicThread - The HEIC decoding thread's script.
 * @param displaySize - The display rendition's longest edge (`displayRenditionSize`).
 * @param previewOnly - Skips the original: a photo whose original couldn't be read, tried once more (#684).
 * @returns The rendered photo; why it can't be read; or null when Immich no longer has it.
 * @throws UnavailableError for any other failure to download it.
 */
async function renderAsset(
  client: ImmichClient,
  asset: ImmichAsset,
  heicThread: URL,
  displaySize: number,
  previewOnly: boolean,
): Promise<RenderedAsset | UnreadableReason | null> {
  const render = async (
    size: "original" | "preview",
  ): Promise<RenderedPhoto | UnreadableReason | null> => {
    let bytes: Uint8Array;
    try {
      ({ bytes } = await client.image(asset.id, size));
    } catch (error) {
      if (!(error instanceof UnavailableError)) throw error;
      if (error.code === "immich_not_found") return null;
      // A body past 30 MB is the file's own failure; any other bad answer may pass.
      if (error.cause instanceof BodyTooLargeError) return "too_large";
      throw error;
    }
    try {
      // The zone only reads the file's own date, which Immich's replaces.
      return await renderPhoto(bytes, { heicThread, timeZone: "UTC", displaySize });
    } catch (error) {
      if (!(error instanceof UnreadableImageError)) throw error;
      return error.reason;
    }
  };
  if (asset.kind === "video") {
    // The poster is Immich's still of the video, rendered as any photo's preview is; then the clip.
    const poster = await render("preview");
    if (poster === null || typeof poster === "string") return poster;
    const clip = await downloadClip(client, asset.id);
    return typeof clip === "string" || clip === null ? clip : { ...poster, clip };
  }
  if (!previewOnly && wantsOriginal(asset)) {
    const original = await render("original");
    if (original !== "too_large" && original !== "unsupported") return original;
  }
  return render("preview");
}

/**
 * A video's clip, Immich's playback encoding, checked to be an MP4 by its `ftyp` box rather than by the type Immich
 * sends, as images are checked by their magic bytes.
 *
 * @param client - The Immich client.
 * @param assetId - The video.
 * @returns The clip's bytes; why it can't be kept; or null when Immich no longer has it.
 * @throws UnavailableError for any other failure to download it.
 */
async function downloadClip(
  client: ImmichClient,
  assetId: string,
): Promise<Uint8Array | UnreadableReason | null> {
  let bytes: Uint8Array;
  try {
    ({ bytes } = await client.clip(assetId));
  } catch (error) {
    if (!(error instanceof UnavailableError)) throw error;
    if (error.code === "immich_not_found") return null;
    if (error.cause instanceof BodyTooLargeError) return "too_large";
    throw error;
  }
  if (bytes.length > MAX_CLIP_BYTES) return "too_large";
  const box = new TextDecoder().decode(bytes.subarray(4, 8));
  return box === "ftyp" ? bytes : "unsupported";
}

/**
 * Saves a downloaded photo. A new one joins its albums, with its description in Immich as its caption and Immich's
 * date, which is also its place in the library; one whose row waits for its files (back in an album, replaced in
 * Immich, or not sent before) is updated in place. One that can't be shown is kept as failed, seen by nobody: tried
 * again at the next sync if Immich couldn't send it, and otherwise not downloaded again.
 *
 * Side effects: writes `photos/<id>/` first, then the row in a transaction under the connection's share lock; when
 * that finds Immich disconnected, the albums unlinked, or the photo gone, it saves nothing, and the files go in the
 * purge's sweep or with the row.
 *
 * @param db - The database client.
 * @param item - The photo, its albums, and its row if it has one.
 * @param rendered - Its renditions, or why it can't be shown.
 * @param options - The environment and the size.
 * @param options.env - The environment, for the photo directory.
 * @param options.displaySize - The size the display rendition was made for.
 * @returns Whether it was saved.
 */
async function savePhoto(
  db: Db,
  item: Download,
  rendered: RenderedAsset | DownloadFailure,
  { env, displaySize }: Pick<RunOptions, "env" | "displaySize">,
): Promise<boolean> {
  const id = item.photoId ?? uuidv7();
  const displayKey = mediaKey(id, "display", "webp");
  const thumbKey = mediaKey(id, "thumb", "webp");
  const failed = typeof rendered === "string";
  const clip = failed ? undefined : rendered.clip;
  if (!failed) {
    const files = [
      { key: displayKey, bytes: rendered.display.bytes },
      { key: thumbKey, bytes: rendered.thumb.bytes },
      ...(clip === undefined ? [] : [{ key: mediaKey(id, "clip", "mp4"), bytes: clip }]),
    ];
    await writePhotoFiles(id, files, env);
  }
  // A preview tried once more and unreadable too is never tried again; Immich failing to send it leaves it to retry.
  const outcome = failed
    ? ({
        status: "failed",
        error: item.previewOnly === true && rendered !== UNAVAILABLE ? PREVIEW_FAILED : rendered,
      } as const)
    : ({
        status: "ready",
        error: null,
        width: rendered.display.width,
        height: rendered.display.height,
        displaySize,
        // A clip's bytes count too, so Settings → Storage shows what clips take (PHO-6).
        bytes: rendered.display.bytes.length + rendered.thumb.bytes.length + (clip?.length ?? 0),
      } as const);
  const video =
    item.asset.kind === "video"
      ? ({ kind: "video", durationMs: item.asset.durationMs } as const)
      : {};
  const takenAt = fromInstant(item.asset.takenAt);
  return db.$transaction(async (tx) => {
    if ((await lockConnection(tx, "share")) === null) return false;
    if (item.photoId === null) {
      const albums = await tx.album.findMany({
        where: { id: { in: item.albumIds }, immichAlbumId: { not: null }, deletedAt: null },
        select: { id: true },
      });
      if (albums.length === 0) return false;
      await tx.photo.create({
        data: {
          id,
          source: "immich",
          sourceRef: item.asset.id,
          displayKey,
          thumbKey,
          caption: captionOf(item.asset),
          takenAt,
          sortedAt: takenAt,
          sourceChecksum: item.asset.checksum,
          ...video,
          ...outcome,
          albums: { create: albums.map((album) => ({ albumId: album.id })) },
        },
      });
    } else {
      // Still in the library and still waiting as it was; a failure again moves it to the back of the queue.
      const { count } = await tx.photo.updateMany({
        where: { id, deletedAt: null, status: "failed", error: item.waitingAs ?? UNAVAILABLE },
        data: { ...outcome, ...video, sourceChecksum: item.asset.checksum },
      });
      if (count === 0) return false;
    }
    // A failed photo is seen by nobody, so only a ready one is news.
    if (!failed) await publishChange(tx, ["photo", "album"], [id]);
    return true;
  });
}

/**
 * Records how a sync ended, and that none is under way. A success clears the error, and the next sync is in 15 minutes,
 * or at once while photos remain to download, or when one was asked for during this one. A failure records its code,
 * and the next try is 15 minutes on, doubling with each failure in a row up to four hours, so a server down for a
 * while costs few requests and is synced within hours of returning.
 *
 * @param db - The database client.
 * @param server - The connection's failures in a row before this sync.
 * @param server.failures - Its failures in a row.
 * @param code - Why this sync failed, or null when it didn't.
 * @param now - The sync's time.
 * @param more - Whether photos remain to download.
 * @param skippedVideos - How many videos the listing left out as too long (PHO-7); null when it wasn't read.
 */
async function recordOutcome(
  db: Db,
  server: { readonly failures: number },
  code: string | null,
  now: Temporal.Instant,
  more: boolean,
  skippedVideos: number | null,
): Promise<void> {
  const failures = code === null ? 0 : server.failures + 1;
  let minutes = more ? 0 : IMMICH_SYNC_MINUTES;
  if (code !== null) {
    minutes = Math.min(MAX_BACKOFF_MINUTES, IMMICH_SYNC_MINUTES * 2 ** (failures - 1));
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
        failures,
        errorCode: code,
        nextSyncAt: asked ? row.next_sync_at : fromInstant(now.add({ minutes })),
        syncStartedAt: null,
        ...(code === null ? { lastSyncedAt: fromInstant(now) } : {}),
        ...(skippedVideos === null ? {} : { skippedVideos }),
      },
    });
    // Settings shows the last sync and its error, and "Syncing…" until a run asked for ends.
    await publishChange(tx, ["immich"]);
  });
}
