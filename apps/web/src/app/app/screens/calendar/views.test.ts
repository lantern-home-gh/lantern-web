// views.test.ts: the view state read from the URL falls back to the surface's defaults, and each view covers the
// days it should.

import { Temporal } from "@app/shared";
import { describe, expect, it } from "vitest";
import { pagedAnchor, parseDays, parseView, parseWeeks, viewRange } from "./views";

describe("view parameters", () => {
  it("falls back to the default for a missing or unknown view", () => {
    expect(parseView(null, "schedule")).toBe("schedule");
    expect(parseView("year", "week")).toBe("week");
    expect(parseView("day", "week")).toBe("day");
  });

  it("keeps the schedule's day count within 1 to 7", () => {
    expect(parseDays(null, 5)).toBe(5);
    expect(parseDays("3", 5)).toBe(3);
    expect(parseDays("0", 5)).toBe(5);
    expect(parseDays("8", 5)).toBe(5);
    expect(parseDays("x", 3)).toBe(3);
  });
});

describe("viewRange", () => {
  // 2031-09-10 is a Wednesday.
  const anchor = Temporal.PlainDate.from("2031-09-10");

  it("covers the week around the anchor from the household's week start", () => {
    expect(viewRange("week", anchor, 1, 5)).toEqual({
      first: Temporal.PlainDate.from("2031-09-08"),
      length: 7,
    });
    expect(viewRange("week", anchor, 0, 5).first.toString()).toBe("2031-09-07");
  });

  it("covers the anchor's day, or the schedule's days from it", () => {
    expect(viewRange("day", anchor, 1, 5)).toEqual({ first: anchor, length: 1 });
    expect(viewRange("schedule", anchor, 1, 3)).toEqual({ first: anchor, length: 3 });
  });

  it("covers six rows from the start of the anchor's month, or the multi-week rows from its week", () => {
    // September 2031 starts on a Monday; with Sunday weeks the grid starts on 31 August.
    expect(viewRange("month", anchor, 1, 5)).toEqual({
      first: Temporal.PlainDate.from("2031-09-01"),
      length: 42,
    });
    expect(viewRange("month", anchor, 0, 5).first.toString()).toBe("2031-08-31");
    expect(viewRange("multiweek", anchor, 1, 5, 2)).toEqual({
      first: Temporal.PlainDate.from("2031-09-08"),
      length: 14,
    });
    expect(parseWeeks(null)).toBe(3);
    expect(parseWeeks("4")).toBe(4);
    expect(parseWeeks("5")).toBe(3);
  });
});

describe("pagedAnchor", () => {
  const anchor = Temporal.PlainDate.from("2031-01-31");

  it("pages a month by months from the first of the month, and the others by their length", () => {
    const month = viewRange("month", anchor, 1, 5);
    expect(pagedAnchor("month", anchor, month, 1).toString()).toBe("2031-02-01");
    expect(pagedAnchor("month", anchor, month, -1).toString()).toBe("2030-12-01");
    const week = viewRange("week", anchor, 1, 5);
    expect(pagedAnchor("week", anchor, week, 1).toString()).toBe("2031-02-03");
    const schedule = viewRange("schedule", anchor, 1, 3);
    expect(pagedAnchor("schedule", anchor, schedule, -1).toString()).toBe("2031-01-28");
  });
});
