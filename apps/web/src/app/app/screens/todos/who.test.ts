// who.test.ts: the members a held to-do check offers, and the words a done to-do shows for who checked it.

import { Temporal, type Member } from "@app/shared";
import { describe, expect, it } from "vitest";
import { doneByWords, whoChoices } from "./who";

const member = (id: string, active = true): Member => ({
  id,
  name: id,
  color: "sky",
  avatarEmoji: null,
  role: "adult",
  birthday: null,
  sortOrder: 0,
  active,
  email: null,
  hasPin: false,
});

describe("whoChoices", () => {
  it("LST-8: offers the to-do's own people first, then the others, in the household's order, active ones only", () => {
    const members = [member("Alex"), member("Sam"), member("Gone", false), member("Maya")];
    expect(whoChoices(members, ["Maya", "Gone"]).map((m) => m.id)).toEqual(["Maya", "Alex", "Sam"]);
  });

  // The contributor's app is Photos alone, and the server refuses her as who did a to-do (#1405).
  it("LST-8: never offers the contributor, even on her own to-do", () => {
    const members = [member("Alex"), { ...member("Rose"), role: "contributor" as const }];
    expect(whoChoices(members, ["Rose"]).map((m) => m.id)).toEqual(["Alex"]);
  });
});

describe("doneByWords", () => {
  const context = {
    today: Temporal.PlainDate.from("2031-03-12"),
    timeZone: "Europe/London",
    locale: "en-GB",
    hourCycle: "h12" as const,
  };

  it("LST-8: words who and when on the household's clock, with the day for another day", () => {
    expect(doneByWords("Sam", Temporal.Instant.from("2031-03-12T19:15:00Z"), context)).toBe(
      "Sam, 7:15 pm",
    );
    expect(doneByWords("Sam", Temporal.Instant.from("2031-03-11T19:15:00Z"), context)).toBe(
      "Sam, Tue 7:15 pm",
    );
    expect(doneByWords(null, Temporal.Instant.from("2031-03-12T07:05:00Z"), context)).toBe(
      "7:05 am",
    );
    expect(doneByWords("Sam", null, context)).toBeNull();
  });

  // Intl's own h24 counts 1 to 24, which showed a to-do checked a quarter past midnight as 24:15.
  it("LST-8: words a 24-hour clock's midnight as 0, not 24", () => {
    const h24 = { ...context, hourCycle: "h24" as const };
    expect(doneByWords("Sam", Temporal.Instant.from("2031-03-12T00:15:00Z"), h24)).toBe(
      "Sam, 0:15",
    );
    expect(doneByWords("Sam", Temporal.Instant.from("2031-03-12T19:15:00Z"), h24)).toBe(
      "Sam, 19:15",
    );
  });
});
