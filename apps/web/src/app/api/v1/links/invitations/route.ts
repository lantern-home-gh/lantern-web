// route.ts: POST /api/v1/links/invitations: an invitation's code for another household, working once within the hour.

import { createLinkInvitation, getDb } from "@app/core";
import type { Temporal } from "@app/shared";
import { defineRoute } from "@/server/route";

export const dynamic = "force-dynamic";

/**
 * Makes an invitation. Admins only (403 otherwise); 422 `no_address` while APP_BASE_URL isn't set. Side effects: as
 * createLinkInvitation.
 */
export const POST = defineRoute({
  method: "POST",
  auth: "required",
  secretResponse: true,
  handler: async ({ principal }): Promise<{ code: string; expiresAt: Temporal.Instant }> =>
    createLinkInvitation(getDb(), principal),
});
