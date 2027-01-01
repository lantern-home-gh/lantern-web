// route.ts: POST /api/v1/links/albums/remove: a linked household no longer sharing an album, signed; its copy here
// goes.

import {
  getDb,
  linkKeyLookup,
  parseLinkedBody,
  readLinkedRequest,
  receiveUnsharedAlbum,
  unsharedAlbumSchema,
} from "@app/core";
import { defineRoute, noContent } from "@/server/route";

export const dynamic = "force-dynamic";

/**
 * Removes the linked album, its photo list, and the photos kept from it (204). Public, but signed: 401 with
 * `LINK_REFUSALS`' code as for every signed route; 422 `invalid_push` for a body that isn't an album's id. Side
 * effects: as receiveUnsharedAlbum.
 *
 * Every plan takes it, unlike a push: a household that moved to the free plan still lists the album, and refusing would
 * have the other one ask again for good.
 */
export const POST = defineRoute({
  method: "POST",
  auth: "public",
  handler: async ({ request }) => {
    const db = getDb();
    const { linkId, body } = await readLinkedRequest(db, request, linkKeyLookup(db));
    const { albumId } = parseLinkedBody(body, unsharedAlbumSchema);
    await receiveUnsharedAlbum(db, linkId, albumId);
    return noContent();
  },
});
