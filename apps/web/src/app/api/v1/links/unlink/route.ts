// route.ts: POST /api/v1/links/unlink: a linked household ending the link, signed; this side's ends too.

import { getDb, linkKeyLookup, readLinkedRequest, receiveUnlink } from "@app/core";
import { defineRoute, noContent } from "@/server/route";

export const dynamic = "force-dynamic";

/**
 * Ends this side of the link the signed request names (204). Public, but signed: 401 with `LINK_REFUSALS`' code for
 * a request unsigned, forged, stale, replayed, or for an unknown link. Side effects: as receiveUnlink.
 */
export const POST = defineRoute({
  method: "POST",
  auth: "public",
  handler: async ({ request }) => {
    const db = getDb();
    const { linkId } = await readLinkedRequest(db, request, linkKeyLookup(db));
    await receiveUnlink(db, linkId);
    return noContent();
  },
});
