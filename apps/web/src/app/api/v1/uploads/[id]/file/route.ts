// route.ts: GET /api/v1/uploads/:id/file: a waiting upload's photo as it was sent, for adults to look at before
// deciding.

import { getDb, openUploadFile } from "@app/core";
import * as z from "zod";
import { defineRoute } from "@/server/route";

export const dynamic = "force-dynamic";

/**
 * The photo's bytes (200), never cached. Adults and admins (403 otherwise); 404 for an upload not waiting, or whose file
 * is gone; 502 while the storage bucket that has it doesn't answer.
 */
export const GET = defineRoute<undefined, undefined, { id: string }>({
  method: "GET",
  plan: "photos",
  auth: "required",
  params: z.object({ id: z.uuid() }),
  handler: async ({ principal, params, request }) => {
    const { body, mimeType } = await openUploadFile(getDb(), principal, params.id, request.signal);
    return new Response(body, {
      headers: {
        // SECURITY: the type is the one its bytes were judged to be; nosniff and a sandbox keep a crafted file inert.
        "Content-Type": mimeType,
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'none'; sandbox",
        "Cache-Control": "private, no-store",
      },
    });
  },
});
