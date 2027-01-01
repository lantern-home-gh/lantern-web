// route.ts: GET /api/v1/links/media/:id: a shared photo's display rendition for the linked household it's shared with,
// signed, which that household's worker fetches and keeps as its own copy.

import { getDb, linkKeyLookup, openSharedPhoto, readLinkedRequest } from "@app/core";
import * as z from "zod";
import { defineRoute } from "@/server/route";

export const dynamic = "force-dynamic";

interface Params {
  id: string;
}

const paramsSchema = z.object({ id: z.uuid() });

/**
 * Sends the photo's display rendition. Public, but signed: 401 with `LINK_REFUSALS`' code for a request unsigned,
 * forged, stale, replayed, or for an unknown link; 404 for a photo not in an album shared with that link, hidden,
 * deleted, or with its file missing; 502 with Immich's code when the photo is there and Immich doesn't answer. Side
 * effects: as readLinkedRequest. Network calls: Immich, for a photo it has.
 */
export const GET = defineRoute<undefined, undefined, Params>({
  method: "GET",
  plan: "photos",
  auth: "public",
  params: paramsSchema,
  handler: async ({ request, params }): Promise<Response> => {
    const db = getDb();
    const { linkId } = await readLinkedRequest(db, request, linkKeyLookup(db));
    const media = await openSharedPhoto(db, linkId, params.id);
    const answer = await media.answer({
      range: null,
      head: request.method === "HEAD",
      signal: request.signal,
    });
    return new Response(answer.body, {
      status: answer.status,
      headers: {
        ...answer.headers,
        // Fetched once by a server, never by a browser, so nothing should keep it.
        "Cache-Control": "no-store",
        // SECURITY: the type comes from a fixed list; nosniff and a sandbox keep a crafted file inert.
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'none'; sandbox",
      },
    });
  },
});
