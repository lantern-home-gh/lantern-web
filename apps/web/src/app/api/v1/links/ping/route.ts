// route.ts: POST /api/v1/links/ping: a linked household checking the link stands, signed; answered with this
// household's name.

import { getDb, linkKeyLookup, readLinkedRequest } from "@app/core";
import { defineRoute } from "@/server/route";

export const dynamic = "force-dynamic";

/**
 * This household's name. Public, but signed: 401 with `LINK_REFUSALS`' code for a request unsigned, forged, stale,
 * replayed, or for an unknown link. Side effects: stores the request's nonce.
 */
export const POST = defineRoute({
  method: "POST",
  auth: "public",
  handler: async ({ request }): Promise<{ name: string }> => {
    const db = getDb();
    await readLinkedRequest(db, request, linkKeyLookup(db));
    const household = await db.household.findFirst({ select: { name: true } });
    return { name: household?.name ?? "Lantern" };
  },
});
