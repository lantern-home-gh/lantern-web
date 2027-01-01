// route.ts: GET /api/v1/links/media/:id: a shared photo for the linked household it's shared with, signed, which that
// household's Lantern asks for each time one of its screens shows the photo.

import { getDb, linkKeyLookup, openSharedPhoto, readLinkedRequest } from "@app/core";
import * as z from "zod";
import { defineRoute } from "@/server/route";

export const dynamic = "force-dynamic";

interface Params {
  id: string;
}

const paramsSchema = z.object({ id: z.uuid() });

/** The size: `thumb`, or the large one without it and for a size this version doesn't know, as older ones do. */
const querySchema = z.object({ size: z.literal("thumb").optional().catch(undefined) });

/**
 * Sends the photo, or its thumbnail with `?size=thumb`. Public, but signed, the query too: 401 with `LINK_REFUSALS`'
 * code for a request unsigned, forged, stale, replayed, or for an unknown link; 404 for a photo not in an album shared
 * with that link, hidden, deleted, or with its file missing; 502 with Immich's code when the photo is there and Immich
 * doesn't answer. Side effects: as readLinkedRequest. Network calls: Immich, for a photo it has.
 */
export const GET = defineRoute<undefined, z.output<typeof querySchema>, Params>({
  method: "GET",
  plan: "photos",
  auth: "public",
  params: paramsSchema,
  query: querySchema,
  handler: async ({ request, params, query }): Promise<Response> => {
    const db = getDb();
    const { linkId } = await readLinkedRequest(db, request, linkKeyLookup(db));
    const media = await openSharedPhoto(db, linkId, params.id, query.size);
    const answer = await media.answer({
      range: null,
      head: request.method === "HEAD",
      signal: request.signal,
    });
    return new Response(answer.body, {
      status: answer.status,
      headers: {
        ...answer.headers,
        // Asked for by a server, never by a browser. The browser behind that one is told what it may keep there.
        "Cache-Control": "no-store",
        // SECURITY: the type comes from a fixed list; nosniff and a sandbox keep a crafted file inert.
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'none'; sandbox",
      },
    });
  },
});
