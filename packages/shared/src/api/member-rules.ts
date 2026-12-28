// member-rules.ts: keyword rules that assign members to events on the wire: "title contains soccer → Mia".

import * as z from "zod";

/**
 * How a rule's pattern matches an event's title. `contains`: the title contains the words, ignoring case and
 * accents. `regex`: an RE2 regular expression, ignoring case (no backreferences or lookaround, which RE2 leaves out
 * so that matching takes linear time).
 */
export const MEMBER_RULE_MATCH_TYPES = ["contains", "regex"] as const;

export const memberRuleMatchSchema = z.enum(MEMBER_RULE_MATCH_TYPES);

export type MemberRuleMatch = z.infer<typeof memberRuleMatchSchema>;

/** The longest pattern a rule takes. */
export const MEMBER_RULE_PATTERN_MAX = 100;

const patternSchema = z.string().trim().min(1).max(MEMBER_RULE_PATTERN_MAX);

/** A rule. Rules apply in `priority` order, from 0; the first that matches an event's title wins. */
export const memberRuleSchema = z.object({
  id: z.uuid(),
  pattern: z.string(),
  matchType: memberRuleMatchSchema,
  priority: z.int(),
  memberIds: z.array(z.uuid()),
});

export type MemberRule = z.infer<typeof memberRuleSchema>;

export const memberRulesResponseSchema = z.array(memberRuleSchema);

/** Body of POST /member-rules. A new rule goes last unless `priority` places it. */
export const newMemberRuleSchema = z.object({
  pattern: patternSchema,
  matchType: memberRuleMatchSchema.default("contains"),
  memberIds: z.array(z.uuid()).min(1).max(50),
  priority: z.int().min(0).max(1000).optional(),
});

export type NewMemberRule = z.infer<typeof newMemberRuleSchema>;

/** Body of PATCH /member-rules/:id; `priority` is the position wanted, and the others move to make room. */
export const memberRuleUpdateSchema = z
  .object({
    pattern: patternSchema,
    matchType: memberRuleMatchSchema,
    memberIds: z.array(z.uuid()).min(1).max(50),
    priority: z.int().min(0).max(1000),
  })
  .partial();

export type MemberRuleUpdate = z.infer<typeof memberRuleUpdateSchema>;

export const memberRuleParamsSchema = z.object({ id: z.uuid() });

/**
 * Whether a title contains a `contains` rule's words, ignoring case and accents ("futbol" is in "Fútbol club"). The
 * server's matching and the Settings preview both use this, so they agree.
 *
 * @param words - The rule's pattern.
 * @param title - An event's title.
 * @returns True when the folded title contains the folded words.
 */
export function titleContains(words: string, title: string): boolean {
  return fold(title).includes(fold(words.trim()));
}

/**
 * Folds case and accents away: decomposed, without combining marks, in lower case.
 *
 * @param text - Any text.
 * @returns The folded text.
 */
function fold(text: string): string {
  return text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}
