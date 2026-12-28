// mutations.ts: writes for Settings → Member rules, through useApiMutation so each runs once per attempt. A rule change
// re-assigns events, so every write refreshes the rules and the calendar.

import {
  apiFetch,
  memberRuleSchema,
  type MemberRule,
  type MemberRuleUpdate,
  type NewMemberRule,
} from "@app/shared";
import * as z from "zod";
import { useApiMutation } from "@/lib/api-mutation";

/**
 * Adds a rule (`POST /member-rules`).
 *
 * @returns The mutation; its input is the rule.
 */
export function useCreateMemberRule() {
  return useApiMutation(
    (body: NewMemberRule, headers): Promise<MemberRule> =>
      apiFetch(memberRuleSchema, "/member-rules", { method: "POST", body, headers }),
    ["member_rule", "event"],
  );
}

/**
 * Changes a rule (`PATCH /member-rules/:id`); `priority` is the position wanted.
 *
 * @returns The mutation; its input is the id and the PATCH body.
 */
export function useUpdateMemberRule() {
  return useApiMutation(
    ({ id, body }: { id: string; body: MemberRuleUpdate }, headers): Promise<MemberRule> =>
      apiFetch(memberRuleSchema, `/member-rules/${id}`, { method: "PATCH", body, headers }),
    ["member_rule", "event"],
  );
}

/**
 * Removes a rule (`DELETE /member-rules/:id`).
 *
 * @returns The mutation; its input is the id.
 */
export function useDeleteMemberRule() {
  return useApiMutation(
    ({ id }: { id: string }, headers) =>
      apiFetch(z.undefined(), `/member-rules/${id}`, { method: "DELETE", headers }),
    ["member_rule", "event"],
  );
}
