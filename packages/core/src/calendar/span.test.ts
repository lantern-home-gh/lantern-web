// span.test.ts: the stored bounds are wide enough to never exclude an occurrence: single events, all-day slack,
// UNTIL and COUNT ends, open-ended rules.

import { Temporal } from "@app/shared";
import { describe, expect, it } from "vitest";
import { spanOf } from "./span";
import type { When } from "./types";

const timed: When = {
  allDay: false,
  start: Temporal.Instant.from("2026-03-23T09:00:00Z"),
  end: Temporal.Instant.from("2026-03-23T10:00:00Z"),
  tzid: "Europe/London",
};
const allDay: When = {
  allDay: true,
  startDate: Temporal.PlainDate.from("2026-07-10"),
  endDate: Temporal.PlainDate.from("2026-07-13"),
};

describe("spanOf", () => {
  it("bounds a single event by its own time, with a day of slack around all-day dates", () => {
    expect(spanOf({ when: timed, rrule: null })).toEqual({
      spanStart: timed.start,
      spanEnd: timed.end,
    });
    const span = spanOf({ when: allDay, rrule: null });
    expect(span.spanStart.toString()).toBe("2026-07-09T00:00:00Z");
    expect(span.spanEnd?.toString()).toBe("2026-07-14T00:00:00Z");
  });

  it("ends at UNTIL plus the length and slack, and walks COUNT to the last occurrence", () => {
    const until = spanOf({ when: timed, rrule: "FREQ=WEEKLY;UNTIL=20260413T080000Z" });
    expect(until.spanEnd?.toString()).toBe("2026-04-14T09:00:00Z");

    const count = spanOf({ when: timed, rrule: "FREQ=WEEKLY;COUNT=3" });
    // Last occurrence 2026-04-06 09:00 wall clock, read as UTC, plus an hour and a day.
    expect(count.spanEnd?.toString()).toBe("2026-04-07T10:00:00Z");

    const dates = spanOf({ when: allDay, rrule: "FREQ=MONTHLY;COUNT=2" });
    expect(dates.spanEnd?.toString()).toBe("2026-08-14T00:00:00Z");
  });

  it("leaves a rule with no end open", () => {
    expect(spanOf({ when: timed, rrule: "FREQ=DAILY" }).spanEnd).toBeNull();
  });

  // Issue #2112: walking the COUNT never ended, so saving such an event held the server's thread for good.
  it("leaves a COUNT rule open when its days never come", () => {
    const rrule = "FREQ=DAILY;BYMONTH=2;BYMONTHDAY=30;COUNT=5";
    expect(spanOf({ when: allDay, rrule }).spanEnd).toBeNull();
  });
});
