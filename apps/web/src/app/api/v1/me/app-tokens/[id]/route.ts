// route.ts: DELETE /api/v1/me/app-tokens/:id: signs one of the person's apps out, from More or from the app itself.

import { getDb, revokeOwnAppToken } from "@app/core";
import { appTokenParamsSchema } from "@app/shared";
import { defineRoute, noContent } from "@/server/route";

export const dynamic = "force-dynamic";

/**
 * Revokes the sign-in and answers 204, also for one already revoked or not the person's. 401 without credentials, 403
 * for a display. Side effects: as revokeOwnAppToken.
 */
export const DELETE = defineRoute({
  method: "DELETE",
  auth: "required",
  params: appTokenParamsSchema,
  handler: async ({ principal, params }) => {
    await revokeOwnAppToken(getDb(), principal, params.id);
    return noContent();
  },
});
