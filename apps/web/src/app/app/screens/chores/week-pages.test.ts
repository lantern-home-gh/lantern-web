// week-pages.test.ts: the Recap and History pages page from the household's current week start, label the week the
// server answered for, and word a missed chore's time in the household's hour cycle.

import { Temporal } from "@app/shared";
import { describe, expect, it } from "vitest";
import { dueWords, pagedWeek, shownWeek, weekRange } from "./week-pages";

const day = (text: string) => Temporal.PlainDate.from(text);
// Wednesday 12 March 2031.
const TODAY = day("2031-03-12");

describe("pagedWeek (RWD-7, CHR-6)", () => {
  it("cuts this week and earlier ones by the week start given", () => {
    expect(pagedWeek(TODAY, 1, 0)).toEqual({ start: day("2031-03-10"), end: day("2031-03-16") });
    expect(pagedWeek(TODAY, 1, 2)).toEqual({ start: day("2031-02-24"), end: day("2031-03-02") });
  });

  // The pages once kept the first day they opened on, so one opened before the household loaded stayed on Sundays.
  it("follows a week start that arrives later, keeping how far back the page is", () => {
    const before = pagedWeek(TODAY, 0, 1);
    const after = pagedWeek(TODAY, 1, 1);
    expect(before.start).toEqual(day("2031-03-02"));
    expect(after.start).toEqual(day("2031-03-03"));
  });
});

describe("the recap's label (RWD-7)", () => {
  const asked = pagedWeek(TODAY, 0, 0);

  it("names the week the server answered for once it has", () => {
    const answered = { start: day("2031-03-10"), end: day("2031-03-16"), members: [] };
    expect(shownWeek(asked, answered)).toEqual(answered);
    expect(weekRange("en-US", shownWeek(asked, answered))).toMatch(/^Mar 10\s–\s16$/u);
  });

  it("names the week asked for until then", () => {
    expect(shownWeek(asked, undefined)).toBe(asked);
    expect(weekRange("en-US", asked)).toMatch(/^Mar 9\s–\s15$/u);
  });

  it("names both months when the week spans two", () => {
    const week = { start: day("2031-03-30"), end: day("2031-04-05") };
    expect(weekRange("en-US", week)).toMatch(/^Mar 30\s–\sApr 5$/u);
  });
});

describe("dueWords (CHR-6)", () => {
  it("words a timed chore on the household's 24-hour clock", () => {
    expect(dueWords("en-US", "h23")(TODAY, "19:30")).toBe("Wed 19:30");
  });

  it("words it on a 12-hour clock", () => {
    expect(dueWords("en-US", "h12")(TODAY, "19:30")).toMatch(/^Wed 7:30\sPM$/u);
  });

  it("gives an untimed chore its weekday alone", () => {
    expect(dueWords("en-US", "h23")(TODAY, null)).toBe("Wed");
  });
});
