// route.ts: GET and POST /api/v1/member-rules: the household's keyword rules that assign members to events.

import { createMemberRule, getDb, listMemberRules } from "@app/core";
import { newMemberRuleSchema, type MemberRule, type NewMemberRule } from "@app/shared";
import { defineRoute, json } from "@/server/route";

export const dynamic = "force-dynamic";

/** The rules in priority order. Every signed-in member and every display may. */
export const GET = defineRoute({
  method: "GET",
  auth: "required",
  handler: ({ principal }): Promise<MemberRule[]> => listMemberRules(getDb(), principal),
});

/**
 * Adds a rule and answers 201. Admins only (403); 422 `invalid_pattern` for a pattern RE2 can't compile, or
 * `unknown_member`. Side effects: as createMemberRule, including `member_rule` and `event` notices.
 */
export const POST = defineRoute<NewMemberRule>({
  method: "POST",
  auth: "required",
  body: newMemberRuleSchema,
  handler: async ({ principal, body }) =>
    json(await createMemberRule(getDb(), principal, body), 201),
});
