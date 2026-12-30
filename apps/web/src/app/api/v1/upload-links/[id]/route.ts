// route.ts: PATCH and DELETE /api/v1/upload-links/:id: changing whether an upload link approves its photos, and revoking
// one, whose page stops answering at once.

import { getDb, revokeUploadLink, updateUploadLink } from "@app/core";
import { uploadLinkPatchSchema, type UploadLinkPatch } from "@app/shared";
import * as z from "zod";
import { defineRoute, json, noContent } from "@/server/route";

export const dynamic = "force-dynamic";

const paramsSchema = z.object({ id: z.uuid() });

/**
 * Changes whether the link's photos are approved as they arrive, and answers with the link (200). Adults and admins (403
 * otherwise); 400 for a bad body; 404 for an unknown or revoked link. Side effects: as updateUploadLink.
 */
export const PATCH = defineRoute<UploadLinkPatch, undefined, { id: string }>({
  method: "PATCH",
  plan: "photos",
  auth: "required",
  params: paramsSchema,
  body: uploadLinkPatchSchema,
  handler: async ({ principal, params, body }) =>
    json(await updateUploadLink(getDb(), principal, params.id, body)),
});

/**
 * Revokes the link (204). Adults and admins (403 otherwise); 404 for an unknown or already revoked link. Side effects:
 * as revokeUploadLink.
 */
export const DELETE = defineRoute<undefined, undefined, { id: string }>({
  method: "DELETE",
  plan: "photos",
  auth: "required",
  params: paramsSchema,
  handler: async ({ principal, params }) => {
    await revokeUploadLink(getDb(), principal, params.id);
    return noContent();
  },
});
