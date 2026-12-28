// streaks.ts: a habit's periods, its progress in the current one, and its streak, as pure functions the server and the
// browser share, so a log queued offline shows its progress and streak at once.

// A habit is a target count per day or per week (RWD-6), such as "Read 20 minutes" five times a week. Days are the
// household's, plain dates already on its clock; a week is cut by the household's week start, as the meal planner's.

import { Temporal } from "../temporal";
import { startOfWeek } from "../week";

/** How often a habit's target comes round. */
export type HabitPeriod = "day" | "week";

/** A habit's count on a day. Days without a log count nothing. */
export interface HabitLog {
  readonly date: Temporal.PlainDate;
  readonly count: number;
}

/** What a habit's progress and streak read. */
export interface HabitRule {
  readonly period: HabitPeriod;
  /** The count that meets a period, at least 1. */
  readonly target: number;
  /** The household's first day of the week, 0 Sunday to 6 Saturday. */
  readonly weekStart: number;
}

/**
 * The first day of the period a day is in.
 *
 * @param date - The day.
 * @param rule - The habit's period and the household's week start.
 * @returns The day itself, or its week's first day.
 */
export function periodStart(date: Temporal.PlainDate, rule: HabitRule): Temporal.PlainDate {
  return rule.period === "day" ? date : startOfWeek(date, rule.weekStart);
}

/** How far back a day can still be logged: a forgotten day this month, not a rewritten year. */
export const HABIT_LOG_DAYS_BACK = 30;

/**
 * The first day a habit's recent logs go back to: the start of the period holding the oldest day that can still be
 * logged, so that period's progress can be worked out from them alone.
 *
 * @param today - Today, on the household's clock.
 * @param rule - The habit's period and the household's week start.
 * @returns The day.
 */
export function recentSince(today: Temporal.PlainDate, rule: HabitRule): Temporal.PlainDate {
  return periodStart(today.subtract({ days: HABIT_LOG_DAYS_BACK }), rule);
}

/**
 * The period before one.
 *
 * @param start - A period's first day.
 * @param rule - The habit's period.
 * @returns The first day of the period before.
 */
function previousPeriod(start: Temporal.PlainDate, rule: HabitRule): Temporal.PlainDate {
  return start.subtract(rule.period === "day" ? { days: 1 } : { weeks: 1 });
}

/**
 * Each period's total, keyed by its first day.
 *
 * @param logs - The habit's logs, any order.
 * @param rule - The habit's period and the household's week start.
 * @returns The totals.
 */
function totals(logs: readonly HabitLog[], rule: HabitRule): Map<string, number> {
  const sums = new Map<string, number>();
  for (const log of logs) {
    const key = periodStart(log.date, rule).toString();
    sums.set(key, (sums.get(key) ?? 0) + log.count);
  }
  return sums;
}

/** Where a habit stands in its current period. */
export interface HabitProgress {
  /** The count so far this period. */
  readonly count: number;
  readonly target: number;
  /** Whether the target is met this period. */
  readonly met: boolean;
}

/**
 * The progress in the period today is in: "3 of 5 this week".
 *
 * @param logs - The habit's logs.
 * @param rule - The habit's rule.
 * @param today - Today, on the household's clock.
 * @returns The count, the target, and whether it's met.
 */
export function habitProgress(
  logs: readonly HabitLog[],
  rule: HabitRule,
  today: Temporal.PlainDate,
): HabitProgress {
  const count = totals(logs, rule).get(periodStart(today, rule).toString()) ?? 0;
  return { count, target: rule.target, met: count >= rule.target };
}

/** A habit's streaks, in periods: days for a daily habit, weeks for a weekly one. */
export interface HabitStreak {
  /**
   * The met periods in a row up to now. The current period counts once it's met, and while it isn't yet, the streak
   * still stands on the ones before it: a week isn't lost until it's over.
   */
  readonly current: number;
  /** The most met periods in a row, ever, the current streak included. */
  readonly longest: number;
}

/**
 * A habit's current and longest streak.
 *
 * @param logs - The habit's logs.
 * @param rule - The habit's rule.
 * @param today - Today, on the household's clock.
 * @returns The streaks.
 */
export function habitStreak(
  logs: readonly HabitLog[],
  rule: HabitRule,
  today: Temporal.PlainDate,
): HabitStreak {
  const sums = totals(logs, rule);
  const met = (start: Temporal.PlainDate) => (sums.get(start.toString()) ?? 0) >= rule.target;
  const now = periodStart(today, rule);

  let current = met(now) ? 1 : 0;
  for (let start = previousPeriod(now, rule); met(start); start = previousPeriod(start, rule)) {
    current += 1;
  }

  // The longest: the runs of met periods, oldest first, never past today's period. Keys sort as ISO dates do.
  const starts = [...sums.keys()].filter((key) => key <= now.toString()).sort();
  let longest = current;
  let run = 0;
  let last: string | null = null;
  for (const key of starts) {
    if ((sums.get(key) ?? 0) < rule.target) {
      run = 0;
      last = null;
      continue;
    }
    const follows = last !== null && periodAfter(last, rule) === key;
    run = follows ? run + 1 : 1;
    last = key;
    longest = Math.max(longest, run);
  }
  return { current, longest };
}

/**
 * The first day of the period after one, as text.
 *
 * @param start - A period's first day, as text.
 * @param rule - The habit's period.
 * @returns The next period's first day, as text.
 */
function periodAfter(start: string, rule: HabitRule): string {
  return Temporal.PlainDate.from(start)
    .add(rule.period === "day" ? { days: 1 } : { weeks: 1 })
    .toString();
}
