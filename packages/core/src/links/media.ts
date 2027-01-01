// media.ts: a shared photo's picture for a linked household: a photo in an album this household shares with that link,
// ready and neither hidden nor deleted, large or as a thumbnail, and nothing else.

// LNK-2. The other Lantern asks with a signed GET each time a screen there shows the photo, so nobody in that household
// needs a login here (docs/decisions/2168-linked-photos-live.md). One from before #2168 asks once for the large one and
// keeps it. A clip (PHO-7) goes as its poster.

import type { Db } from "../db";
import { NotFoundError } from "../errors";
import { Places } from "../net/places";
import { KEPT_PHOTO, openPicture, type OpenedPicture } from "../photos/source";
import { LINK_STILLS } from "./live";

/**
 * Each link's places, by its id. Immich is asked for 8 stills at once, whoever they're for. Without these, a household
 * that asks for hundreds would fill that queue, and this household's own pictures would time out behind them.
 */
const places = new Map<string, Places>();

/**
 * Opens a photo for a linked household, only while it's in a live album shared with that link, ready, and neither hidden
 * nor deleted, as a push lists it.
 *
 * @param db - The database client.
 * @param linkId - This side's id for the link, from the verified request.
 * @param photoId - The photo, as a push named it.
 * @param rendition - `thumb` for a grid, `display` for a large view.
 * @returns The picture, unopened: its ETag, and a way to answer a request for it, which waits while the link has as many
 *   under way as a Lantern asks for.
 * @throws NotFoundError for a photo not shared with the link, hidden, deleted, unprocessed, or with its file missing.
 */
export async function openSharedPhoto(
  db: Db,
  linkId: string,
  photoId: string,
  rendition: "display" | "thumb" = "display",
): Promise<OpenedPicture> {
  const photo = await db.photo.findFirst({
    where: {
      id: photoId,
      status: "ready",
      hidden: false,
      deletedAt: null,
      // A share that was stopped stays until the other household has been told, and shares nothing meanwhile.
      albums: {
        some: { album: { deletedAt: null, linkShares: { some: { linkId, stoppedAt: null } } } },
      },
    },
    select: { displayKey: true, thumbKey: true, ...KEPT_PHOTO },
  });
  if (photo === null) throw new NotFoundError("There is no such photo shared with this link.");
  const picture = await openPicture(
    db,
    photo,
    rendition === "thumb" ? photo.thumbKey : photo.displayKey,
  );
  const own = places.get(linkId) ?? new Places(LINK_STILLS);
  places.set(linkId, own);
  return {
    etag: picture.etag,
    answer: async (request) => {
      const release = await own.take(request.signal);
      try {
        return await picture.answer(request);
      } finally {
        release();
      }
    },
  };
}
