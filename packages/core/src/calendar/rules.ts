// rules.ts: keyword rules as matching uses them: loading them in priority order, whether a title matches one rule, and
// which members the first matching rule names. member-rules.ts changes them; the events API applies them.

import { titleContains } from "@app/shared";
import { RE2JS } from "re2js";
import type { Db, Tx } from "../db";
import { ValidationFailedError } from "../errors";

/** A rule as matching needs it. */
export interface RuleRecord {
  readonly id: string;
  readonly pattern: string;
  readonly matchType: "contains" | "regex";
  readonly priority: number;
  readonly memberIds: readonly string[];
}

/**
 * The rules in priority order.
 *
 * @param db - The database client or a transaction.
 * @returns The rules, as matching needs them.
 */
export async function loadRules(db: Db | Tx): Promise<RuleRecord[]> {
  const rows = await db.memberRule.findMany({
    include: { members: { select: { memberId: true } } },
    orderBy: [{ priority: "asc" }, { createdAt: "asc" }],
  });
  return rows.map((row) => ({
    id: row.id,
    pattern: row.pattern,
    matchType: row.matchType,
    priority: row.priority,
    memberIds: row.members.map((member) => member.memberId),
  }));
}

/**
 * A test for one rule's pattern. A `regex` pattern is compiled by RE2 (through re2js), which matches in time linear
 * in the title whatever the pattern: patterns are typed by people, titles come from outside feeds, and every events
 * request runs every rule, so a pattern that backtracks exponentially in JavaScript's own engine could stall the
 * server. RE2 has no backreferences or lookaround, so such patterns are refused here, as are malformed ones. The
 * refusal is worded for both, since most are simply mistyped (an unclosed bracket); the editor tells the two apart
 * by whether the browser's own engine reads the pattern.
 *
 * @param rule - The pattern and how it matches.
 * @returns A function telling whether a title matches.
 * @throws ValidationFailedError `invalid_pattern` for a regular expression RE2 can't compile.
 */
export function compileRule(
  rule: Pick<RuleRecord, "pattern" | "matchType">,
): (title: string) => boolean {
  if (rule.matchType === "contains") return (title) => titleContains(rule.pattern, title);
  let compiled: RE2JS;
  try {
    compiled = RE2JS.compile(rule.pattern, RE2JS.CASE_INSENSITIVE);
  } catch {
    throw new ValidationFailedError(
      "That pattern isn't a regular expression Lantern can read.",
      "invalid_pattern",
    );
  }
  return (title) => compiled.test(title);
}

/**
 * Who each title is for by the rules: the members of the first rule, by priority, whose pattern matches. Answers are
 * cached per title, since a series repeats its title in every occurrence.
 *
 * @param rules - The household's rules, in any order. One that no longer compiles (stored before a library change)
 *   is skipped rather than failing every request.
 * @returns A function from a title to the members, or `null` when no rule matches.
 */
export function ruleAssigner(
  rules: readonly RuleRecord[],
): (title: string) => readonly string[] | null {
  const tests = [...rules]
    .sort((a, b) => a.priority - b.priority)
    .flatMap((rule) => {
      try {
        return [{ matches: compileRule(rule), memberIds: rule.memberIds }];
      } catch {
        return [];
      }
    });
  const answers = new Map<string, readonly string[] | null>();
  return (title) => {
    const known = answers.get(title);
    if (known !== undefined) return known;
    const answer = tests.find((test) => test.matches(title))?.memberIds ?? null;
    answers.set(title, answer);
    return answer;
  };
}
