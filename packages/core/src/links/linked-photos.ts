// linked-photos.ts: the photos of albums a linked household shares here: each one its push listed fetched from that
// household, signed, and kept as this household's own photo in the linked album; and photos leaving once unlisted.

// LNK-2 (docs/decisions/947-album-shares.md). A copy here keeps the screensaver going while the other household is
// unreachable. What's fetched is the other side's display rendition, WebP without metadata, rendered again at this
// household's own display size, as any library photo is.

import { mediaKey, nowInstant, type Temporal } from "@app/shared";
import { publishChange } from "../changes/notify";
import type { Db, Tx } from "../db";
import { fromInstant } from "../db/dates";
import { discardPhotoFiles, removePhotoFiles, writePhotoFiles } from "../files/photos";
import { uuidv7 } from "../ids";
import { makeRenditions } from "../images/process";
import { sniffImage } from "../images/sniff";
import { readCappedBytes } from "../net/read-body";
import { displayRenditionSize } from "../photos/display-size";
import { linkKeyState } from "./keys";
import { fetchLinked, type LinkSendDeps } from "./send";

/** The photos fetched in one run, at most; the rest wait for the next minute. */
const BATCH = 20;

/** The largest rendition a linked household may send: far above a 3840 px WebP. */
const MAX_PHOTO_BYTES = 15 * 1024 * 1024;

/** The wait after a photo's first failed fetch, doubling up to a day. */
const RETRY_MINUTES = 15;
const MAX_BACKOFF_MINUTES = 24 * 60;

/** What fetching needs, and what tests replace. */
export interface LinkedPhotoDeps extends LinkSendDeps {
  /** The environment, for where photos are stored. */
  readonly env?: Readonly<Record<string, string | undefined>>;
}

/** A photo waiting to be fetched, with the link it comes through. */
interface Waiting {
  readonly id: string;
  readonly albumId: string;
  readonly remoteId: string;
  readonly caption: string | null;
  readonly takenAt: Date | null;
  readonly failures: number;
  readonly link: { readonly peerAddress: string; readonly peerLinkId: string };
}

/**
 * Fetches one photo's rendition from the household that shares it and renders it at this household's size.
 *
 * @param db - The database client.
 * @param photo - The photo.
 * @param deps - The fetch, the time, and the secret.
 * @returns The renditions, or null when the other household couldn't be reached, refused, or sent something that
 *   isn't a readable image; each counts as a failure and is tried again later.
 * Network calls: one signed GET to the other household's `/api/v1/links/media/<id>`.
 */
async function download(
  db: Db,
  photo: Waiting,
  deps: LinkedPhotoDeps,
): Promise<Awaited<ReturnType<typeof makeRenditions>> | null> {
  try {
    const answer = await fetchLinked(
      db,
      {
        address: photo.link.peerAddress,
        path: `/api/v1/links/media/${photo.remoteId}`,
        linkId: photo.link.peerLinkId,
      },
      deps,
    );
    if (!answer.ok) {
      await answer.body?.cancel().catch(() => undefined);
      return null;
    }
    const bytes = await readCappedBytes(answer, MAX_PHOTO_BYTES);
    if (sniffImage(bytes) === null) return null;
    return await makeRenditions(bytes, { displaySize: await displayRenditionSize(db) });
  } catch {
    // Unreachable, refused by the guard, too slow, too large, or unreadable: all the other household's to mend.
    return null;
  }
}

/**
 * Keeps a fetched photo: its files first, then its row in the linked album, unless the push dropped it or the album
 * went while it was fetched, when the files go again.
 *
 * Concurrency: the waiting row is locked before the photo is made, so a push or an unshare deleting it waits, and then
 * finds the photo and takes it out ({@link leaveUnlistedPhotos}).
 *
 * @param db - The database client.
 * @param photo - The photo.
 * @param rendered - Its renditions.
 * @param deps - The time and the environment.
 * @returns Whether it was kept.
 *
 * Side effects: writes the photo's files and its `photo`, `album_photo`, and `linked_photo` rows; publishes `photo`
 *   and `album` notices.
 */
async function keep(
  db: Db,
  photo: Waiting,
  rendered: Awaited<ReturnType<typeof makeRenditions>>,
  deps: LinkedPhotoDeps & { readonly now: Temporal.Instant },
): Promise<boolean> {
  const id = uuidv7();
  const displayKey = mediaKey(id, "display", "webp");
  const thumbKey = mediaKey(id, "thumb", "webp");
  await writePhotoFiles(
    id,
    [
      { key: displayKey, bytes: rendered.display.bytes },
      { key: thumbKey, bytes: rendered.thumb.bytes },
    ],
    deps.env,
  );
  const kept = await db.$transaction(async (tx) => {
    const waiting = await tx.$queryRaw<{ id: string }[]>`
      SELECT lp."id" FROM "linked_photo" lp JOIN "album" a ON a."id" = lp."album_id"
      WHERE lp."id" = ${photo.id}::uuid AND lp."photo_id" IS NULL AND a."deleted_at" IS NULL
      FOR UPDATE OF lp`;
    if (waiting.length === 0) return false;
    await tx.photo.create({
      data: {
        id,
        source: "linked",
        sourceRef: photo.id,
        displayKey,
        thumbKey,
        status: "ready",
        width: rendered.display.width,
        height: rendered.display.height,
        displaySize: await displayRenditionSize(tx),
        bytes: rendered.display.bytes.length + rendered.thumb.bytes.length,
        caption: photo.caption,
        takenAt: photo.takenAt,
        sortedAt: photo.takenAt ?? fromInstant(deps.now),
        albums: { create: { albumId: photo.albumId } },
      },
    });
    await tx.linkedPhoto.update({ where: { id: photo.id }, data: { photoId: id, failures: 0 } });
    await publishChange(tx, ["photo", "album"], [id, photo.albumId]);
    return true;
  });
  if (!kept) await discardPhotoFiles(id, deps.env);
  return kept;
}

/**
 * Keeps a waiting photo as the copy already kept of the same photo in another album the same link shares, without
 * fetching it again: the other household may share one photo in several albums, and each would otherwise be fetched
 * and stored once per album.
 *
 * Concurrency: the waiting row and the row holding the copy are both locked, so a push or an unshare deleting the
 * holder waits until this row holds the copy too, and its {@link leaveUnlistedPhotos} then keeps the copy; one that
 * deleted the holder first leaves nothing found here, and the photo is fetched instead.
 *
 * @param db - The database client.
 * @param photo - The waiting photo.
 * @returns Whether a copy was found and kept for it.
 *
 * Side effects: adds the copy to the album (`album_photo`) and links the `linked_photo` row to it; publishes `photo`
 *   and `album` notices.
 */
async function keepExistingCopy(db: Db, photo: Waiting): Promise<boolean> {
  return db.$transaction(async (tx) => {
    const found = await tx.$queryRaw<{ photo_id: string }[]>`
      SELECT other."photo_id" FROM "linked_photo" lp
        JOIN "album" a ON a."id" = lp."album_id"
        JOIN "album" oa ON oa."link_id" = a."link_id"
        JOIN "linked_photo" other ON other."album_id" = oa."id" AND other."remote_id" = lp."remote_id"
        JOIN "photo" p ON p."id" = other."photo_id"
      WHERE lp."id" = ${photo.id}::uuid AND lp."photo_id" IS NULL AND a."deleted_at" IS NULL
        AND oa."deleted_at" IS NULL AND p."deleted_at" IS NULL
      LIMIT 1
      FOR UPDATE OF lp, other`;
    const photoId = found[0]?.photo_id;
    if (photoId === undefined) return false;
    await tx.albumPhoto.createMany({
      data: [{ albumId: photo.albumId, photoId }],
      skipDuplicates: true,
    });
    await tx.linkedPhoto.update({ where: { id: photo.id }, data: { photoId, failures: 0 } });
    await publishChange(tx, ["photo", "album"], [photoId, photo.albumId]);
    return true;
  });
}

/**
 * Fetches the photos of linked albums that wait, the longest waiting first, up to 20 a run: each from the household
 * that shares it, kept as this household's own, or as the copy already kept of the same photo in another of the
 * link's albums. A failure waits 15 minutes, doubling up to a day.
 *
 * Network calls: one signed GET per photo not kept already to the other household. Side effects: as {@link keep}
 * and {@link keepExistingCopy}; a failure's count
 * and next try on its `linked_photo` row.
 *
 * @param db - The database client.
 * @param deps - The fetch, the time, the secret, and the environment.
 * @returns How many were kept and how many failed.
 */
export async function fetchDueLinkedPhotos(
  db: Db,
  deps: LinkedPhotoDeps = {},
): Promise<{ fetched: number; failed: number; unreadable?: true }> {
  const now = deps.now ?? nowInstant();
  // A link key this APP_SECRET_KEY can't read signs nothing, so nothing is fetched or put off (#1942).
  if ((await linkKeyState(db, deps)) === "unreadable") {
    return { fetched: 0, failed: 0, unreadable: true };
  }
  const rows = await db.linkedPhoto.findMany({
    where: {
      photoId: null,
      nextFetchAt: { lte: fromInstant(now) },
      // A link waiting to be linked again fetches nothing: the other household would refuse the new key (#1938).
      album: { deletedAt: null, link: { is: { relinkNeededAt: null } } },
    },
    include: {
      album: { select: { link: { select: { peerAddress: true, peerLinkId: true } } } },
    },
    orderBy: { nextFetchAt: "asc" },
    take: BATCH,
  });
  const done = { fetched: 0, failed: 0 };
  for (const row of rows) {
    const { link } = row.album;
    if (link === null) continue;
    const photo: Waiting = { ...row, link };
    if (await keepExistingCopy(db, photo)) {
      done.fetched += 1;
      continue;
    }
    const rendered = await download(db, photo, { ...deps, now });
    if (rendered !== null) {
      if (await keep(db, photo, rendered, { ...deps, now })) done.fetched += 1;
      continue;
    }
    const failures = row.failures + 1;
    const minutes = Math.min(MAX_BACKOFF_MINUTES, RETRY_MINUTES * 2 ** (failures - 1));
    await db.linkedPhoto.updateMany({
      where: { id: row.id, photoId: null },
      data: { failures, nextFetchAt: fromInstant(now.add({ minutes })) },
    });
    done.failed += 1;
  }
  return done;
}

/**
 * Takes out of the library, softly, every linked photo no `linked_photo` row holds any more: one its album's push no
 * longer lists, or whose album was unshared or unlinked. It looks for every such photo rather than those the caller
 * deleted rows for, so a photo kept by a fetch that committed meanwhile goes too.
 *
 * Side effects: sets `deleted_at` on those photos. The caller publishes the notice, and removes their files once the
 * transaction has committed ({@link removeLeftPhotoFiles}), since files can't roll back.
 *
 * @param tx - The transaction.
 * @param now - When they leave.
 * @returns The photos that left.
 */
export async function leaveUnlistedPhotos(tx: Tx, now: Temporal.Instant): Promise<string[]> {
  const leaving = await tx.photo.findMany({
    where: { source: "linked", deletedAt: null, linkedFrom: { none: {} } },
    select: { id: true },
  });
  const ids = leaving.map((photo) => photo.id);
  if (ids.length > 0) {
    await tx.photo.updateMany({
      where: { id: { in: ids } },
      data: { deletedAt: fromInstant(now) },
    });
  }
  return ids;
}

/**
 * Removes the files of linked photos that left, once their removal has committed. A failure leaves them for the
 * purge, which removes a deleted photo's files 30 days on.
 *
 * @param ids - The photos.
 * @param env - The environment.
 *
 * Side effects: deletes `photos/<id>/` for each.
 */
export async function removeLeftPhotoFiles(
  ids: readonly string[],
  env: Readonly<Record<string, string | undefined>> = process.env,
): Promise<void> {
  for (const id of ids) await removePhotoFiles(id, env).catch(() => undefined);
}
