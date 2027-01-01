// albums.ts: albums shared between linked households: an admin choosing which Immich albums a link shares, the worker
// pushing each one's photo list, signed, and the other side keeping the list in a linked album.

// A push lists the album's photos (ids, captions, dates, sizes), not the photos themselves: the receiving household asks
// the sharing one for a picture, with a signed request, each time a screen shows it, and keeps none of them
// (docs/decisions/947-album-shares.md, 2168-linked-photos-live.md). Clips (PHO-7) go as their posters only.

import { createHash } from "node:crypto";
import { instantSchema, nowInstant, type Temporal } from "@app/shared";
import * as z from "zod";
import { recordAudit } from "../audit";
import { publishChange } from "../changes/notify";
import type { Db, Tx } from "../db";
import { fromInstant, toInstant } from "../db/dates";
import { KeysUnreadableError, NotFoundError, ValidationFailedError } from "../errors";
import { authorize } from "../permissions";
import type { Principal } from "../principal";
import {
  claimPhotos,
  keepListed,
  leaveUnlistedPhotos,
  lockLink,
  removeLeftPhotoFiles,
} from "./linked-photos";
import { linkKeyState } from "./keys";
import { postLinked, recordPushOutcome, sendLinked, type LinkSendDeps } from "./send";

/** How often a healthy share is pushed with no change, to catch anything the other side lost. */
const SWEEP_MINUTES = 15;

/** The longest wait between pushes while the other household fails. */
const MAX_BACKOFF_MINUTES = 4 * 60;

/** The most photos one push lists: far more than a shared album holds, and a cap on what the receiver reads. */
const MAX_PHOTOS = 5000;

/** Where a linked household is told an album stopped, so it removes its copy. */
const REMOVE_PATH = "/api/v1/links/albums/remove";

/** What a push carries: the sharing household's id for the album, its name, and its photos. */
export const sharedAlbumSchema = z.object({
  albumId: z.uuid(),
  name: z.string().min(1).max(80),
  photos: z
    .array(
      z.object({
        id: z.uuid(),
        caption: z.string().max(500).nullable(),
        takenAt: instantSchema.nullable(),
        width: z.int().positive().nullable(),
        height: z.int().positive().nullable(),
      }),
    )
    .max(MAX_PHOTOS),
});

/** What an unshare carries: the album that stops. */
export const unsharedAlbumSchema = z.object({ albumId: z.uuid() });

/**
 * Shares one of this household's Immich albums with a link, repeatably. Its first push goes at the worker's next
 * minute.
 *
 * Side effects: creates the `link_album_share` row; audits `link.share_album`; publishes a `link` notice.
 *
 * @param db - The database client.
 * @param principal - A signed-in admin only (`household.export`), never a display, even with a PIN.
 * @param linkId - The link.
 * @param albumId - The album: a live one from Immich, never one a linked household shares here.
 * @throws ForbiddenError for anyone but a signed-in admin; NotFoundError for a link that doesn't exist;
 *   ValidationFailedError `not_shareable` for an album that isn't a live Immich one.
 */
export async function shareAlbum(
  db: Db,
  principal: Principal,
  linkId: string,
  albumId: string,
): Promise<void> {
  authorize(principal, "household.export");
  await db.$transaction(async (tx) => {
    if ((await tx.link.findUnique({ where: { id: linkId }, select: { id: true } })) === null) {
      throw new NotFoundError("There is no such link.");
    }
    const album = await tx.album.findFirst({
      where: { id: albumId, deletedAt: null, immichAlbumId: { not: null } },
      select: { id: true },
    });
    if (album === null) {
      throw new ValidationFailedError("Only an album from Immich can be shared.", "not_shareable");
    }
    const { count } = await tx.linkAlbumShare.createMany({
      data: [{ linkId, albumId }],
      skipDuplicates: true,
    });
    if (count === 0) return;
    await recordAudit(tx, {
      principal,
      action: "link.share_album",
      entity: "link",
      entityId: linkId,
      diff: { albumId },
    });
    await publishChange(tx, ["link"], [linkId]);
  });
}

/**
 * Stops sharing an album with a link, repeatably, and tells the other household so it removes its copy.
 *
 * Network calls: one signed POST to the other household's `/api/v1/links/albums/remove`, its failure only logged.
 * Side effects: deletes the `link_album_share` row; audits `link.unshare_album`; publishes a `link` notice.
 *
 * @param db - The database client.
 * @param principal - Admins only (`settings.manage`).
 * @param linkId - The link.
 * @param albumId - The album.
 * @param deps - The fetch, the time, and the secret.
 * @throws ForbiddenError for anyone but an admin.
 */
export async function unshareAlbum(
  db: Db,
  principal: Principal,
  linkId: string,
  albumId: string,
  deps: LinkSendDeps = {},
): Promise<void> {
  authorize(principal, "settings.manage");
  // Unsharing removes the share here and then tells the other household with a signed request, which would be lost.
  // While the link key can't be read (a restore under another key), nothing that the other household would have to
  // check is started: an admin puts the old key back or resets it first (#1947).
  if ((await linkKeyState(db, deps)) === "unreadable") throw new KeysUnreadableError("links");
  const link = await db.$transaction(async (tx) => {
    const { count } = await tx.linkAlbumShare.deleteMany({ where: { linkId, albumId } });
    if (count === 0) return null;
    await recordAudit(tx, {
      principal,
      action: "link.unshare_album",
      entity: "link",
      entityId: linkId,
      diff: { albumId },
    });
    await publishChange(tx, ["link"], [linkId]);
    return tx.link.findUnique({ where: { id: linkId } });
  });
  if (link === null) return;
  try {
    const answer = await sendLinked(
      db,
      {
        address: link.peerAddress,
        path: REMOVE_PATH,
        linkId: link.peerLinkId,
        body: { albumId },
      },
      deps,
    );
    await answer.body?.cancel().catch(() => undefined);
  } catch {
    // The other household keeps the list until its next unlink; nothing more is sent from here. It gets no picture: a
    // photo is sent only while its album is shared (media.ts).
  }
}

/**
 * What a push of an album says: its name, and its ready photos that aren't hidden or deleted, oldest first.
 *
 * @param db - The database client.
 * @param album - The album.
 * @param album.id - Its id.
 * @param album.name - Its name.
 * @returns The push.
 */
async function albumPush(
  db: Db,
  album: { readonly id: string; readonly name: string },
): Promise<z.input<typeof sharedAlbumSchema>> {
  const rows = await db.albumPhoto.findMany({
    where: { albumId: album.id, photo: { status: "ready", hidden: false, deletedAt: null } },
    select: {
      photo: { select: { id: true, caption: true, takenAt: true, width: true, height: true } },
    },
    orderBy: [{ photo: { sortedAt: "asc" } }, { photoId: "asc" }],
    take: MAX_PHOTOS,
  });
  return {
    albumId: album.id,
    name: album.name,
    photos: rows.map(({ photo }) => ({
      id: photo.id,
      caption: photo.caption,
      takenAt: photo.takenAt === null ? null : toInstant(photo.takenAt).toString(),
      width: photo.width,
      height: photo.height,
    })),
  };
}

/**
 * Pushes the album shares that are due, one at a time: those whose photo list differs from the last one sent (its
 * hash), so a change, a photo leaving included, reaches the other household within a minute; and those whose sweep or
 * backoff time has come. A share whose album was deleted (no longer chosen from Immich, Immich disconnected, or gone
 * from it) tells the other household to remove its copy instead, at once, and goes once it has, before the purge
 * would take it without a word.
 *
 * Network calls: one signed POST per share to the other household's `/api/v1/links/albums`, or its
 * `/api/v1/links/albums/remove`. Side effects: each share's last hash and push, next push, and failure, or its
 * deletion once a removal went through; its link's last contact after a request that went through; a `link` notice
 * after a request that went through or a change of error.
 *
 * @param db - The database client.
 * @param deps - The fetch, the time, and the secret.
 * @returns How many were pushed or removed, and how many failed.
 */
export async function sendDueAlbumShares(
  db: Db,
  deps: LinkSendDeps = {},
): Promise<{ sent: number; failed: number; unreadable?: true }> {
  const now = deps.now ?? nowInstant();
  // A link key this APP_SECRET_KEY can't read signs nothing, so nothing is picked or marked failed (#1942).
  if ((await linkKeyState(db, deps)) === "unreadable") {
    return { sent: 0, failed: 0, unreadable: true };
  }
  // A link waiting to be linked again sends nothing: the other household would refuse the new key (#1938).
  const shares = await db.linkAlbumShare.findMany({
    where: { link: { relinkNeededAt: null } },
    include: { link: true, album: { select: { id: true, name: true, deletedAt: true } } },
  });
  const done = { sent: 0, failed: 0 };
  for (const share of shares) {
    const { albumId } = share;
    const removing = share.album.deletedAt !== null;
    const swept = toInstant(share.nextSendAt).epochMilliseconds <= now.epochMilliseconds;
    let ok: boolean;
    let hash: string | null = null;
    if (removing) {
      // Like a changed list, a removal goes at once, but waits out the backoff while the other household fails.
      if (!swept && share.failures > 0) continue;
      ok = await postLinked(db, share.link, REMOVE_PATH, { albumId }, { ...deps, now });
    } else {
      const push = await albumPush(db, share.album);
      hash = createHash("sha256").update(JSON.stringify(push)).digest("hex");
      if (!swept && !(share.failures === 0 && hash !== share.lastSentHash)) continue;
      ok = await postLinked(db, share.link, "/api/v1/links/albums", push, { ...deps, now });
    }
    done[ok ? "sent" : "failed"] += 1;
    // While failing, the backoff doubles from the sweep up to four hours; a success goes back to the sweep.
    const failures = ok ? 0 : share.failures + 1;
    const minutes = ok
      ? SWEEP_MINUTES
      : Math.min(MAX_BACKOFF_MINUTES, SWEEP_MINUTES * 2 ** (failures - 1));
    const errorCode = ok ? null : "link_unreachable";
    // The share may have gone meanwhile (unshared or unlinked), so it's written with updateMany and deleteMany, which a
    // missing row doesn't fail.
    const { count } = await db.$transaction(async (tx) => {
      await recordPushOutcome(tx, share.linkId, {
        ok,
        errorChanged: errorCode !== share.errorCode,
        now,
      });
      if (removing && ok) return tx.linkAlbumShare.deleteMany({ where: { id: share.id } });
      return tx.linkAlbumShare.updateMany({
        where: { id: share.id },
        data: {
          failures,
          errorCode,
          nextSendAt: fromInstant(now.add({ minutes })),
          ...(ok ? { lastSentAt: fromInstant(now), lastSentHash: hash } : {}),
        },
      });
    });
    // Unshared while the push was on its way: the unshare's removal may have reached the other household first, and
    // the push then made a new linked album there that nothing else would remove. Removing again is harmless, and is
    // skipped when the album was shared again meanwhile, since that share's push brings the copy up to date.
    if (
      count === 0 &&
      !removing &&
      (await db.linkAlbumShare.count({ where: { linkId: share.linkId, albumId } })) === 0
    ) {
      await postLinked(db, share.link, REMOVE_PATH, { albumId }, { ...deps, now });
    }
  }
  return done;
}

/**
 * A linked household's push: its album kept here as a linked album, made the first time and named "Garcia's Summer"
 * after the household and album, with its photos as pushed, each ready at once ({@link keepListed}). Photos no longer
 * listed leave it, and the library too unless another of the link's albums lists them.
 *
 * Side effects: creates or renames the linked album; as {@link claimPhotos}, {@link keepListed}, and
 * {@link leaveUnlistedPhotos}; removes the files of photos that left and were stored here; publishes `album` and
 * `photo` notices.
 *
 * @param db - The database client.
 * @param linkId - This side's id for the link, from the verified request.
 * @param push - The album and its photos.
 * @param now - The time.
 * @throws NotFoundError once the households are unlinked.
 */
export async function receiveSharedAlbum(
  db: Db,
  linkId: string,
  push: z.infer<typeof sharedAlbumSchema>,
  now: Temporal.Instant = nowInstant(),
): Promise<void> {
  // By id, in the database's own form, so one listed twice is one.
  const listed = new Map(push.photos.map((photo) => [photo.id.toLowerCase(), photo]));
  const left = await db.$transaction(
    async (tx) => {
      // Two pushes at once would both add a photo that's in both their albums.
      await lockLink(tx, linkId, "update");
      const link = await tx.link.findUnique({ where: { id: linkId } });
      // Unlinked since the request was verified, perhaps while this waited for the lock.
      if (link === null) throw new NotFoundError("There is no such link.");
      await claimPhotos(tx, linkId);
      const name = `${link.peerName}'s ${push.name}`.slice(0, 80);
      const known = await tx.album.findFirst({
        where: { linkId, linkedRemoteId: push.albumId, deletedAt: null },
      });
      const { id } =
        known === null
          ? await tx.album.create({ data: { name, linkId, linkedRemoteId: push.albumId } })
          : known.name === name
            ? known
            : await tx.album.update({ where: { id: known.id }, data: { name } });
      const changed = await keepListed(tx, { id, linkId }, listed, now);
      const leaving = await leaveUnlistedPhotos(tx, linkId, now);
      await publishChange(tx, ["album", "photo"], [id, ...changed, ...leaving]);
      return leaving;
    },
    // Past Prisma's 5 seconds, for an album of thousands on a slow disk.
    { timeout: 60_000 },
  );
  await removeLeftPhotoFiles(db, "/api/v1/links/albums", left);
}

/**
 * Removes a link's linked albums, or one of them, softly, with their photo lists and photos, as unsharing or unlinking
 * does.
 *
 * Side effects: locks the link; sets `deleted_at` on the albums and clears their remote ids, so the same album shared
 * again makes a new one; deletes their `linked_photo` rows; as {@link claimPhotos} and {@link leaveUnlistedPhotos};
 * publishes `album` and `photo` notices. The caller removes the files of photos stored here once the transaction has
 * committed ({@link removeLeftPhotoFiles}).
 *
 * @param tx - The transaction. One that deletes the link calls this first: a photo or picture still shown would name a
 *   household that can't be asked any more, and the database refuses that.
 * @param linkId - The link.
 * @param remoteId - The sharing household's id for one album; all of the link's without it.
 * @param now - The time.
 * @returns The photos that left.
 */
export async function removeLinkedAlbums(
  tx: Tx,
  linkId: string,
  remoteId: string | null,
  now: Temporal.Instant = nowInstant(),
): Promise<string[]> {
  await lockLink(tx, linkId, "update");
  await claimPhotos(tx, linkId);
  const albums = await tx.album.findMany({
    where: {
      linkId,
      deletedAt: null,
      ...(remoteId === null ? {} : { linkedRemoteId: remoteId }),
    },
    select: { id: true },
  });
  const ids = albums.map((album) => album.id);
  await tx.linkedPhoto.deleteMany({ where: { albumId: { in: ids } } });
  await tx.album.updateMany({
    where: { id: { in: ids } },
    data: { deletedAt: fromInstant(now), linkedRemoteId: null },
  });
  const left = await leaveUnlistedPhotos(tx, linkId, now);
  if (ids.length > 0) await publishChange(tx, ["album", "photo"], [...ids, ...left]);
  return left;
}

/**
 * The other household stopped sharing an album: it goes here too, its photos with it.
 *
 * Side effects: as {@link removeLinkedAlbums}, then removes the files of photos stored here.
 *
 * @param db - The database client.
 * @param linkId - This side's id for the link, from the verified request.
 * @param remoteId - The sharing household's id for the album.
 */
export async function receiveUnsharedAlbum(
  db: Db,
  linkId: string,
  remoteId: string,
): Promise<void> {
  const left = await db.$transaction((tx) => removeLinkedAlbums(tx, linkId, remoteId));
  await removeLeftPhotoFiles(db, "/api/v1/links/albums/remove", left);
}
