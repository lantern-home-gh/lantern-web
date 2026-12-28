// streaks.test.ts: a habit's progress and streaks: daily and weekly habits, a week starting on another day, a missed
// period, a period met early, a habit started mid-week, and a DST change between days.

import { describe, expect, it } from "vitest";
import { Temporal } from "../temporal";
import {
  HABIT_LOG_DAYS_BACK,
  habitProgress,
  habitStreak,
  periodStart,
  recentSince,
  type HabitLog,
  type HabitRule,
} from "./streaks";

const day = (text: string) => Temporal.PlainDate.from(text);
const log = (text: string, count = 1): HabitLog => ({ date: day(text), count });

// Wednesday 12 March 2031; the week runs Monday to Sunday unless a test says otherwise.
const TODAY = day("2031-03-12");
const DAILY: HabitRule = { period: "day", target: 1, weekStart: 1 };
const WEEKLY: HabitRule = { period: "week", target: 5, weekStart: 1 };

// #1052: the recent logs a habit carries reach the whole period of the oldest day that can still be logged.
describe("recentSince", () => {
  it("is 30 days back for a daily habit, and that day's week's first day for a weekly one", () => {
    expect(HABIT_LOG_DAYS_BACK).toBe(30);
    // 30 days before Wednesday 12 March is Monday 10 February.
    expect(recentSince(TODAY, DAILY)).toEqual(day("2031-02-10"));
    expect(recentSince(TODAY, WEEKLY)).toEqual(day("2031-02-10"));
    expect(recentSince(TODAY, { ...WEEKLY, weekStart: 0 })).toEqual(day("2031-02-09"));
  });
});

describe("periodStart", () => {
  it("is the day itself for a daily habit, and the week's first day by the household's week start", () => {
    expect(periodStart(TODAY, DAILY)).toEqual(TODAY);
    expect(periodStart(TODAY, WEEKLY)).toEqual(day("2031-03-10"));
    expect(periodStart(TODAY, { ...WEEKLY, weekStart: 0 })).toEqual(day("2031-03-09"));
    // A Sunday starts its own week when weeks start on Sunday, and ends the week when they start on Monday.
    expect(periodStart(day("2031-03-16"), { ...WEEKLY, weekStart: 0 })).toEqual(day("2031-03-16"));
    expect(periodStart(day("2031-03-16"), WEEKLY)).toEqual(day("2031-03-10"));
  });
});

describe("habitProgress", () => {
  it("counts this period's logs against the target", () => {
    const logs = [log("2031-03-09"), log("2031-03-10", 2), log("2031-03-12")];
    expect(habitProgress(logs, WEEKLY, TODAY)).toEqual({ count: 3, target: 5, met: false });
    // Sunday the 9th is last week's when weeks start on Monday, and this week's when they start on Sunday.
    expect(habitProgress(logs, { ...WEEKLY, weekStart: 0 }, TODAY)).toEqual({
      count: 4,
      target: 5,
      met: false,
    });
    expect(habitProgress(logs, DAILY, TODAY)).toEqual({ count: 1, target: 1, met: true });
  });
});

describe("habitStreak", () => {
  it("RWD-6: counts the days in a row, today once it's met, and keeps the streak while today isn't yet", () => {
    const logs = [log("2031-03-09"), log("2031-03-10"), log("2031-03-11")];
    expect(habitStreak(logs, DAILY, TODAY)).toEqual({ current: 3, longest: 3 });
    expect(habitStreak([...logs, log("2031-03-12")], DAILY, TODAY)).toEqual({
      current: 4,
      longest: 4,
    });
  });

  it("RWD-6: a missed day ends the streak, and the longest remembers the run before it", () => {
    const logs = [
      log("2031-03-05"),
      log("2031-03-06"),
      log("2031-03-07"),
      log("2031-03-11"),
      log("2031-03-12"),
    ];
    expect(habitStreak(logs, DAILY, TODAY)).toEqual({ current: 2, longest: 3 });
    // Yesterday missed: nothing in a row up to now but today.
    expect(habitStreak([log("2031-03-10"), log("2031-03-12")], DAILY, TODAY)).toEqual({
      current: 1,
      longest: 1,
    });
  });

  it("RWD-6: counts weeks met in a row, a week met early counting at once", () => {
    const logs = [
      // The week of 24 February: met.
      ...["2031-02-24", "2031-02-25", "2031-02-26", "2031-02-27", "2031-02-28"].map((date) =>
        log(date),
      ),
      // The week of 3 March: met with two big days.
      log("2031-03-03", 3),
      log("2031-03-06", 2),
      // This week, met by Wednesday.
      log("2031-03-10", 2),
      log("2031-03-11", 2),
      log("2031-03-12"),
    ];
    expect(habitStreak(logs, WEEKLY, TODAY)).toEqual({ current: 3, longest: 3 });
    // This week not met yet: the two before still stand.
    expect(habitStreak(logs.slice(0, -1), WEEKLY, TODAY)).toEqual({ current: 2, longest: 2 });
  });

  it("RWD-6: a habit started mid-week has its first week like any other", () => {
    const logs = ["2031-03-12", "2031-03-13", "2031-03-14", "2031-03-15", "2031-03-16"].map(
      (date) => log(date),
    );
    expect(habitStreak(logs, WEEKLY, day("2031-03-16"))).toEqual({ current: 1, longest: 1 });
    expect(habitStreak(logs.slice(0, 3), WEEKLY, day("2031-03-14"))).toEqual({
      current: 0,
      longest: 0,
    });
  });

  // Days are plain dates on the household's clock, so the night the clocks change is a day like any other.
  it("RWD-6: keeps a daily streak across a DST change", () => {
    const logs = ["2031-03-29", "2031-03-30", "2031-03-31"].map((date) => log(date));
    expect(habitStreak(logs, DAILY, day("2031-03-31"))).toEqual({ current: 3, longest: 3 });
  });

  it("never counts a log past today", () => {
    expect(
      habitStreak([log("2031-03-12"), log("2031-03-13"), log("2031-03-14")], DAILY, TODAY),
    ).toEqual({
      current: 1,
      longest: 1,
    });
  });
});
