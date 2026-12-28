// rules.test.ts: keyword rules' matching: words ignoring case and accents, RE2 patterns, the first rule by priority
// winning, and patterns that would backtrack catastrophically in JavaScript's own engine staying fast.

import { describe, expect, it } from "vitest";
import { ValidationFailedError } from "../errors";
import { compileRule, ruleAssigner, type RuleRecord } from "./rules";

const rule = (
  id: string,
  pattern: string,
  matchType: "contains" | "regex",
  priority: number,
  memberIds: string[],
): RuleRecord => ({ id, pattern, matchType, priority, memberIds });

describe("compileRule", () => {
  it("matches words anywhere in the title, ignoring case and accents", () => {
    const soccer = compileRule({ pattern: "  soccer ", matchType: "contains" });
    expect(soccer("Soccer practice")).toBe(true);
    expect(soccer("Kids' SOCCER")).toBe(true);
    expect(soccer("Football")).toBe(false);
    expect(compileRule({ pattern: "futbol", matchType: "contains" })("Fútbol club")).toBe(true);
    expect(compileRule({ pattern: "café", matchType: "contains" })("Cafe with Gran")).toBe(true);
  });

  it("matches a regular expression ignoring case", () => {
    const sport = compileRule({ pattern: "^(soccer|football)\\b", matchType: "regex" });
    expect(sport("Football at 10")).toBe(true);
    expect(sport("Watch football")).toBe(false);
  });

  it("refuses what RE2 leaves out, such as backreferences and lookarounds", () => {
    expect(() => compileRule({ pattern: "(a)\\1", matchType: "regex" })).toThrow(
      expect.objectContaining({ code: "invalid_pattern" }),
    );
    expect(() => compileRule({ pattern: "(?=a)b", matchType: "regex" })).toThrow(
      expect.objectContaining({ code: "invalid_pattern" }),
    );
  });

  // An unclosed group once read as "backreferences and lookarounds aren't supported", blaming RE2 for a typo.
  it("refuses a malformed pattern without blaming RE2's missing features", () => {
    for (const pattern of ["(standup", "a{2,1}", "[b-a]"]) {
      let refusal: unknown;
      try {
        compileRule({ pattern, matchType: "regex" });
      } catch (error) {
        refusal = error;
      }
      expect(refusal).toBeInstanceOf(ValidationFailedError);
      expect(refusal).toMatchObject({ code: "invalid_pattern" });
      expect(String(refusal)).not.toMatch(/backreference|lookaround/);
    }
  });

  // The guard against a pattern stalling every events request: nested and stacked quantifiers that take
  // exponential or high-polynomial time in a backtracking engine stay linear in RE2.
  it("matches pathological patterns against long titles quickly", () => {
    const title = `${"a".repeat(200)}!`;
    for (const pattern of ["(a+)+b", "(a|aa)*b", "a*a*a*a*a*a*a*b"]) {
      const matches = compileRule({ pattern, matchType: "regex" });
      const started = performance.now();
      expect(matches(title)).toBe(false);
      expect(performance.now() - started).toBeLessThan(100);
    }
  });
});

describe("ruleAssigner", () => {
  it("gives a title the members of the first matching rule by priority, or null", () => {
    const assign = ruleAssigner([
      rule("late", "practice", "contains", 1, ["ben"]),
      rule("first", "soccer", "contains", 0, ["mia"]),
    ]);
    expect(assign("Soccer practice")).toEqual(["mia"]);
    expect(assign("Piano practice")).toEqual(["ben"]);
    expect(assign("Dentist")).toBeNull();
  });

  it("skips a stored rule that no longer compiles instead of failing every request", () => {
    const assign = ruleAssigner([
      rule("broken", "(a)\\1", "regex", 0, ["mia"]),
      rule("fine", "swim", "contains", 1, ["ben"]),
    ]);
    expect(assign("Swimming")).toEqual(["ben"]);
  });
});
