// route.ts: POST /api/v1/links/albums: a linked household's push of an album it shares, signed: its photo list, kept
// here in a linked album whose photos the worker fetches.

import {
  getDb,
  linkKeyLookup,
  parseLinkedBody,
  readLinkedRequest,
  receiveSharedAlbum,
  sharedAlbumSchema,
} from "@app/core";
import { defineRoute, noContent } from "@/server/route";

export const dynamic = "force-dynamic";

/**
 * Keeps the pushed album's photo list (204). Public, but signed: 401 with `LINK_REFUSALS`' code for a request
 * unsigned, forged, stale, replayed, or for an unknown link; 422 `invalid_push` for a body that isn't an album. Side effects: as
 * receiveSharedAlbum.
 */
export const POST = defineRoute({
  method: "POST",
  plan: "photos",
  auth: "public",
  handler: async ({ request }) => {
    const db = getDb();
    const { linkId, body } = await readLinkedRequest(db, request, linkKeyLookup(db));
    const push = parseLinkedBody(body, sharedAlbumSchema);
    await receiveSharedAlbum(db, linkId, push);
    return noContent();
  },
});
