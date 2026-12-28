// route.ts: DELETE /api/v1/upload-links/:id: revoking an upload link, whose page stops answering at once.

import { getDb, revokeUploadLink } from "@app/core";
import * as z from "zod";
import { defineRoute, noContent } from "@/server/route";

export const dynamic = "force-dynamic";

/**
 * Revokes the link (204). Adults and admins (403 otherwise); 404 for an unknown or already revoked link. Side effects:
 * as revokeUploadLink.
 */
export const DELETE = defineRoute<undefined, undefined, { id: string }>({
  method: "DELETE",
  plan: "photos",
  auth: "required",
  params: z.object({ id: z.uuid() }),
  handler: async ({ principal, params }) => {
    await revokeUploadLink(getDb(), principal, params.id);
    return noContent();
  },
});
