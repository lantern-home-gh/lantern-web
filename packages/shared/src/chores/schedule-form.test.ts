// schedule-form.test.ts: the picker's schedules and their rules: each kind written and read back the same, rules read
// in any case or order, the defaults a kind takes from the first day, and the rules the picker doesn't offer.

import { describe, expect, it } from "vitest";
import { Temporal } from "../temporal";
import {
  scheduleFromRule,
  scheduleOfKind,
  scheduleToRule,
  type ScheduleForm,
} from "./schedule-form";

/** A Wednesday, the second of its month. */
const START = Temporal.PlainDate.from("2031-03-12");

describe("scheduleToRule and scheduleFromRule", () => {
  const cases: readonly (readonly [ScheduleForm, string | null])[] = [
    [{ kind: "once" }, null],
    [{ kind: "daily", every: 1 }, "FREQ=DAILY"],
    [{ kind: "daily", every: 3 }, "FREQ=DAILY;INTERVAL=3"],
    [{ kind: "weekdays" }, "FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR"],
    [{ kind: "weekly", every: 2, days: [2] }, "FREQ=WEEKLY;INTERVAL=2;BYDAY=TU"],
    [{ kind: "weekly", every: 1, days: [1, 4, 7] }, "FREQ=WEEKLY;BYDAY=MO,TH,SU"],
    [{ kind: "monthly_day", every: 1, day: 15 }, "FREQ=MONTHLY;BYMONTHDAY=15"],
    [{ kind: "monthly_day", every: 3, day: -1 }, "FREQ=MONTHLY;INTERVAL=3;BYMONTHDAY=-1"],
    [{ kind: "monthly_weekday", every: 1, nth: 2, weekday: 3 }, "FREQ=MONTHLY;BYDAY=2WE"],
    [{ kind: "monthly_weekday", every: 1, nth: -1, weekday: 5 }, "FREQ=MONTHLY;BYDAY=-1FR"],
  ];

  it.each(cases)("CHR-1: writes %j as %s, and reads it back the same", (form, rule) => {
    expect(scheduleToRule(form)).toBe(rule);
    expect(scheduleFromRule(rule, START)).toEqual(form);
  });

  it("CHR-1: writes the weekdays once each in the week's order, whatever order they were picked in", () => {
    expect(scheduleToRule({ kind: "weekly", every: 1, days: [5, 1, 5] })).toBe(
      "FREQ=WEEKLY;BYDAY=MO,FR",
    );
  });

  it("CHR-1: reads a rule naming no day from the first day, and a rule in any case or order", () => {
    expect(scheduleFromRule("FREQ=WEEKLY", START)).toEqual({ kind: "weekly", every: 1, days: [3] });
    expect(scheduleFromRule("FREQ=MONTHLY", START)).toEqual({
      kind: "monthly_day",
      every: 1,
      day: 12,
    });
    expect(scheduleFromRule("byday=fr,mo;freq=weekly;interval=2", START)).toEqual({
      kind: "weekly",
      every: 2,
      days: [1, 5],
    });
  });

  // A chore made through the API can carry an end date or parts the picker never writes; the editor must not
  // misread it as something it isn't.
  it("reads a rule the picker doesn't offer as null", () => {
    for (const rule of [
      "FREQ=DAILY;UNTIL=20310401",
      "FREQ=DAILY;COUNT=3",
      "FREQ=YEARLY",
      "FREQ=WEEKLY;BYDAY=2TU",
      "FREQ=MONTHLY;BYDAY=5MO",
      "FREQ=MONTHLY;BYDAY=1MO;BYMONTHDAY=1",
      "FREQ=DAILY;INTERVAL=100",
      "nonsense",
    ]) {
      expect(scheduleFromRule(rule, START), rule).toBeNull();
    }
  });
});

describe("scheduleOfKind", () => {
  it("CHR-1: fills a kind in from the first day, keeping how often", () => {
    expect(scheduleOfKind("weekly", START, { kind: "daily", every: 2 })).toEqual({
      kind: "weekly",
      every: 2,
      days: [3],
    });
    expect(scheduleOfKind("monthly_day", START)).toEqual({
      kind: "monthly_day",
      every: 1,
      day: 12,
    });
    expect(scheduleOfKind("monthly_weekday", START)).toEqual({
      kind: "monthly_weekday",
      every: 1,
      nth: 2,
      weekday: 3,
    });
  });

  // Not every month has a 29th, 30th, or 31st, or a fifth of a weekday, so those start as the month's last.
  it("CHR-1: starts a late first day as the last day of the month, or the last of its weekday", () => {
    const late = Temporal.PlainDate.from("2031-03-31");
    expect(scheduleOfKind("monthly_day", late)).toEqual({ kind: "monthly_day", every: 1, day: -1 });
    expect(scheduleOfKind("monthly_weekday", late)).toEqual({
      kind: "monthly_weekday",
      every: 1,
      nth: -1,
      weekday: 1,
    });
  });
});
