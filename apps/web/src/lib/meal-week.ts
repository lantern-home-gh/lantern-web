// meal-week.ts: which week of meals is "this week": today in the household's zone, cut by its week start, so the
// planner, the header's tonight's dinner, and the Today panel read the very same query.
"use client";

import { Temporal, startOfWeek } from "@app/shared";
import { useMealWeek } from "./queries";
import { useNow } from "./use-now";

/**
 * The first day of the household's week containing an instant.
 *
 * @param now - The instant.
 * @param timeZone - The household's zone: "today" is its date, whatever the device's zone.
 * @param weekStart - The household's week start, 0 = Sunday to 6 = Saturday.
 * @returns The week's first day.
 */
export function mealWeekStartFor(
  now: Temporal.Instant,
  timeZone: string,
  weekStart: number,
): Temporal.PlainDate {
  return startOfWeek(now.toZonedDateTimeISO(timeZone).toPlainDate(), weekStart);
}

/**
 * This week's meals, by the exact key every reader uses.
 *
 * @param timeZone - The household's zone.
 * @param weekStart - The household's week start.
 * @param enabled - False until the household is known.
 * @returns The week's first day and its query.
 */
export function useThisMealWeek(timeZone: string, weekStart: number, enabled = true) {
  const now = useNow(timeZone).toInstant();
  const start = mealWeekStartFor(now, timeZone, weekStart);
  return { start, week: useMealWeek(start, enabled) };
}
