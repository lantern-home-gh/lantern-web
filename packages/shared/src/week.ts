// week.ts: the week arithmetic the calendar views and the meal planner share: where a week starts for the household's
// setting, and the seven days from there.

import { Temporal } from "./temporal";

/**
 * The first day of the week a date falls in.
 *
 * @param date - Any day.
 * @param weekStart - The household's week start, 0 = Sunday to 6 = Saturday (SPEC Section 5).
 * @returns That week's first day.
 */
export function startOfWeek(date: Temporal.PlainDate, weekStart: number): Temporal.PlainDate {
  // Temporal counts Monday as 1 and Sunday as 7; the setting counts Sunday as 0, so Sunday's 7 becomes 0 here.
  const weekday = date.dayOfWeek % 7;
  return date.subtract({ days: (weekday - weekStart + 7) % 7 });
}

/**
 * The seven days of a week.
 *
 * @param first - The week's first day.
 * @returns The days, first to last.
 */
export function weekDays(first: Temporal.PlainDate): Temporal.PlainDate[] {
  return Array.from({ length: 7 }, (_, index) => first.add({ days: index }));
}
