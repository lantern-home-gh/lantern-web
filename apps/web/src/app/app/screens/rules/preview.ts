// preview.ts: which of the coming events a rule being edited would match, for the editor's preview, and why a pattern
// was refused. Words match as the server does (`titleContains`); patterns are read by the browser's own engine.

import { titleContains, type MemberRuleMatch, type Occurrence } from "@app/shared";
import { originOf } from "../calendar/sources";

/** One matching event: its title and its first occurrence in the window. */
export interface PreviewMatch {
  readonly title: string;
  readonly first: Occurrence;
}

/**
 * The distinct titles among the occurrences that a rule would match, each with its first occurrence, in time order.
 *
 * NOTE: the server matches patterns with RE2, the browser with its own engine. They agree on the common syntax
 * (words, alternatives, anchors, character classes, repeats); a pattern RE2 refuses is reported when it's saved.
 *
 * @param rule - The words or pattern, and how it matches.
 * @param rule.pattern - The words or pattern.
 * @param rule.matchType - How it matches.
 * @param occurrences - The coming occurrences, in time order.
 * @returns The matches, or `null` for a pattern the browser can't read, which isn't a regular expression at all.
 */
export function previewMatches(
  rule: { pattern: string; matchType: MemberRuleMatch },
  occurrences: readonly Occurrence[],
): PreviewMatch[] | null {
  const pattern = rule.pattern.trim();
  if (pattern === "") return [];
  let matches: (title: string) => boolean;
  if (rule.matchType === "contains") {
    matches = (title) => titleContains(pattern, title);
  } else {
    const compiled = readPattern(pattern);
    if (compiled === null) return null;
    matches = (title) => compiled.test(title);
  }
  const seen = new Map<string, PreviewMatch>();
  for (const occurrence of occurrences) {
    // Rules assign stored events only: a birthday, a holiday, a meal, or a to-do is never theirs to assign.
    if (originOf(occurrence.source) === "virtual" || seen.has(occurrence.title)) continue;
    if (matches(occurrence.title)) {
      seen.set(occurrence.title, { title: occurrence.title, first: occurrence });
    }
  }
  return [...seen.values()];
}

/**
 * A pattern as the browser's own regular expressions read it, ignoring case: with Unicode semantics where they read
 * it, and else without, whose looser rules accept what RE2 also does, such as `\_`, so a valid pattern isn't called
 * invalid.
 *
 * @param pattern - The pattern.
 * @returns The expression, or `null` when neither reads it.
 */
function readPattern(pattern: string): RegExp | null {
  for (const flags of ["iu", "i"]) {
    try {
      return new RegExp(pattern, flags);
    } catch {
      // Try the next flags.
    }
  }
  return null;
}

/**
 * Why the server refused a pattern (422 `invalid_pattern`), which it words the same either way. A pattern the
 * browser reads too is one RE2 leaves out (a backreference, a lookaround); one it doesn't read is malformed, such as
 * an unclosed bracket, and calling that unsupported would blame RE2 for a typo.
 *
 * @param pattern - The pattern the server refused.
 * @returns `unsupported_pattern` or `invalid_pattern`, each a key under `app.rules.failures`.
 */
export function patternRefusal(pattern: string): "invalid_pattern" | "unsupported_pattern" {
  return readPattern(pattern.trim()) === null ? "invalid_pattern" : "unsupported_pattern";
}
