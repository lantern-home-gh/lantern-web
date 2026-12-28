// route.ts: PATCH and DELETE /api/v1/member-rules/:id: one keyword rule's pattern, members, and priority, and its
// removal.

import { deleteMemberRule, getDb, updateMemberRule } from "@app/core";
import { memberRuleParamsSchema, memberRuleUpdateSchema, type MemberRuleUpdate } from "@app/shared";
import { defineRoute, noContent } from "@/server/route";

export const dynamic = "force-dynamic";

interface Params {
  id: string;
}

/**
 * Changes a rule; `priority` is the position wanted. Admins only; 404 for an unknown rule; 422 as for POST.
 * Side effects: as updateMemberRule.
 */
export const PATCH = defineRoute<MemberRuleUpdate, undefined, Params>({
  method: "PATCH",
  auth: "required",
  params: memberRuleParamsSchema,
  body: memberRuleUpdateSchema,
  handler: ({ principal, params, body }) => updateMemberRule(getDb(), principal, params.id, body),
});

/** Removes a rule and answers 204. Admins only; 404 for an unknown rule. Side effects: as deleteMemberRule. */
export const DELETE = defineRoute<undefined, undefined, Params>({
  method: "DELETE",
  auth: "required",
  params: memberRuleParamsSchema,
  handler: async ({ principal, params }) => {
    await deleteMemberRule(getDb(), principal, params.id);
    return noContent();
  },
});
