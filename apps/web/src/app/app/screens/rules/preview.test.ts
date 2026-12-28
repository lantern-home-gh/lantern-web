// preview.test.ts: the member rule editor's preview, which matches words as the server does, and its wording of a
// pattern the server refused, as malformed or as something RE2 leaves out.

import type { Occurrence } from "@app/shared";
import { Temporal } from "@app/shared";
import { describe, expect, it } from "vitest";
import { patternRefusal, previewMatches } from "./preview";

const occurrence = (
  title: string,
  day: number,
  source: Occurrence["source"] = "local",
): Occurrence => ({
  eventId: `${title}-${String(day)}`,
  calendarId: "0190f3a0-0000-7000-8000-000000000001",
  sourceEventId: `${title}-${String(day)}`,
  originalStart: `2031-08-0${String(day)}`,
  recurring: false,
  title,
  description: null,
  location: null,
  when: {
    allDay: true,
    startDate: Temporal.PlainDate.from(`2031-08-0${String(day)}`),
    endDate: Temporal.PlainDate.from(`2031-08-0${String(day + 1)}`),
  },
  memberIds: [],
  color: "slate",
  source,
});

const coming = [
  occurrence("Fútbol club", 1),
  occurrence("Swimming", 2),
  occurrence("Fútbol club", 3),
  occurrence("Futbol Fan", 4, "birthday"),
];

describe("previewMatches", () => {
  it("matches words ignoring case and accents, listing each title once with its first occurrence", () => {
    const found = previewMatches({ pattern: "futbol", matchType: "contains" }, coming);
    expect(found?.map((match) => [match.title, match.first.originalStart])).toEqual([
      ["Fútbol club", "2031-08-01"],
    ]);
  });

  it("matches a pattern ignoring case, and returns null for one it can't read", () => {
    expect(
      previewMatches({ pattern: "^swim", matchType: "regex" }, coming)?.map((m) => m.title),
    ).toEqual(["Swimming"]);
    expect(previewMatches({ pattern: "(unclosed", matchType: "regex" }, coming)).toBeNull();
    expect(previewMatches({ pattern: "  ", matchType: "contains" }, coming)).toEqual([]);
  });

  // A holiday was listed, though rules assign stored events only and never a holiday (#1345).
  it("leaves out the virtual occurrences no rule assigns", () => {
    const found = previewMatches({ pattern: "day", matchType: "contains" }, [
      occurrence("Labor Day", 1, "holiday"),
      occurrence("Mia's birthday", 2, "birthday"),
      occurrence("Dinner: Sunday roast", 3, "meal"),
      occurrence("Book the holiday", 4, "todo"),
      occurrence("Field day", 5, "email"),
      occurrence("Day trip", 6, "feed"),
    ]);
    expect(found?.map((match) => match.title)).toEqual(["Field day", "Day trip"]);
  });

  it("reads a pattern the Unicode rules refuse with the looser ones, as RE2 does", () => {
    expect(
      previewMatches({ pattern: "swim\\_", matchType: "regex" }, [occurrence("swim_club", 1)]),
    ).toHaveLength(1);
  });
});

describe("patternRefusal", () => {
  // An unclosed group was once refused as using what RE2 leaves out (#1398); it's a typo, so it's called invalid.
  it("calls a pattern no engine reads invalid, and one only RE2 refuses unsupported", () => {
    expect(patternRefusal("(standup")).toBe("invalid_pattern");
    expect(patternRefusal("a{2,1}")).toBe("invalid_pattern");
    expect(patternRefusal("(a)\\1")).toBe("unsupported_pattern");
    expect(patternRefusal(" (?=a)b ")).toBe("unsupported_pattern");
  });
});
