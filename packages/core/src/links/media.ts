// media.ts: a shared photo's file for a linked household: the display rendition of a photo in an album this household
// shares with that link, ready and neither hidden nor deleted, and nothing else.

// LNK-2. The receiving worker fetches each photo it was pushed with a signed GET and keeps its own copy, so the other
// household never needs a login here (docs/decisions/947-album-shares.md). A clip (PHO-7) goes as its poster.

import type { Db } from "../db";
import { NotFoundError } from "../errors";
import { KEPT_PHOTO, openPicture, type OpenedPicture } from "../photos/source";

/**
 * Opens a photo's display rendition for a linked household, only while it's in a live album shared with that link,
 * ready, and neither hidden nor deleted, as a push lists it.
 *
 * @param db - The database client.
 * @param linkId - This side's id for the link, from the verified request.
 * @param photoId - The photo, as a push named it.
 * @returns The picture, unopened: its ETag, and a way to answer a request for it.
 * @throws NotFoundError for a photo not shared with the link, hidden, deleted, unprocessed, or with its file missing.
 */
export async function openSharedPhoto(
  db: Db,
  linkId: string,
  photoId: string,
): Promise<OpenedPicture> {
  const photo = await db.photo.findFirst({
    where: {
      id: photoId,
      status: "ready",
      hidden: false,
      deletedAt: null,
      albums: { some: { album: { deletedAt: null, linkShares: { some: { linkId } } } } },
    },
    select: { displayKey: true, ...KEPT_PHOTO },
  });
  if (photo === null) throw new NotFoundError("There is no such photo shared with this link.");
  return openPicture(db, photo, photo.displayKey);
}
