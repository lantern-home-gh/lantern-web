// route.ts: PUT /api/v1/me/buddy: the signed-in member chooses their own buddy avatar.

import { getDb, setOwnBuddy } from "@app/core";
import { ownBuddySchema, type Member, type OwnBuddy } from "@app/shared";
import { defineRoute } from "@/server/route";

export const dynamic = "force-dynamic";

/**
 * Sets the signed-in member's buddy, or clears it with null, and answers with the member. 401 without credentials,
 * 403 for a display or a login without a member, 400 for a buddy outside the set. Side effects: as setOwnBuddy.
 */
export const PUT = defineRoute<OwnBuddy>({
  method: "PUT",
  auth: "required",
  body: ownBuddySchema,
  handler: ({ principal, body }): Promise<Member> => setOwnBuddy(getDb(), principal, body.buddyId),
});
