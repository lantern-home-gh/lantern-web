// route.ts: PUT /api/v1/members/:id/pin: set or replace a member's PIN for the parental lock.

import { getDb, setMemberPin } from "@app/core";
import { memberParamsSchema, memberPinRequestSchema, type MemberPinRequest } from "@app/shared";
import { defineRoute, noContent } from "@/server/route";

// Evaluated on every request, never prerendered at build time.
export const dynamic = "force-dynamic";

/**
 * Sets the PIN and answers 204. An admin may set any adult's or admin's; an adult their own. 403 otherwise, 404 for
 * an unknown id, 409 `member_inactive` for a deactivated member, 422 `pin_not_allowed` for a child or contributor.
 */
export const PUT = defineRoute<MemberPinRequest, undefined, { id: string }>({
  method: "PUT",
  auth: "required",
  params: memberParamsSchema,
  body: memberPinRequestSchema,
  handler: async ({ principal, params, body }) => {
    await setMemberPin(getDb(), principal, params.id, body.pin);
    return noContent();
  },
});
