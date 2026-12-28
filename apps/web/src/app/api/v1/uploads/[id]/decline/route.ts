// route.ts: POST /api/v1/uploads/:id/decline: declining a relative's upload, which deletes it.

import { declineUpload, getDb } from "@app/core";
import * as z from "zod";
import { defineRoute, noContent } from "@/server/route";

export const dynamic = "force-dynamic";

/**
 * Declines the upload (204), deleting its file. Adults and admins (403 otherwise); 404 for an upload not waiting or
 * being approved. Side effects: as declineUpload.
 */
export const POST = defineRoute<undefined, undefined, { id: string }>({
  method: "POST",
  plan: "photos",
  auth: "required",
  params: z.object({ id: z.uuid() }),
  handler: async ({ principal, params }) => {
    await declineUpload(getDb(), principal, params.id);
    return noContent();
  },
});
