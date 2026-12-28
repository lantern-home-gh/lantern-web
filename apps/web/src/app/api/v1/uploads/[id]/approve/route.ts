// route.ts: POST /api/v1/uploads/:id/approve: approving a relative's upload, which the worker then carries out.

import { approveUpload, getDb } from "@app/core";
import * as z from "zod";
import { defineRoute, json } from "@/server/route";

export const dynamic = "force-dynamic";

/**
 * Approves the upload (202), repeatably while it waits; the worker carries it out. Adults and admins (403 otherwise);
 * 404 for an upload not waiting. Side effects: as approveUpload.
 */
export const POST = defineRoute<undefined, undefined, { id: string }>({
  method: "POST",
  plan: "photos",
  auth: "required",
  params: z.object({ id: z.uuid() }),
  handler: async ({ principal, params }) => {
    await approveUpload(getDb(), principal, params.id);
    return json({ queued: true }, 202);
  },
});
