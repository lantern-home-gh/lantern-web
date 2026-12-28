// week-to-plan.ts: the next week still to plan, for Meals' Plan ahead: the first week after this one with no meal in a
// shown slot.

// MEAL-9 (#1918; docs/decisions/1918-plan-ahead.md). Pure, so the server's read and the browser's offline fallback
// choose alike: the server knows every week, while offline only the weeks the device has kept are known, and an
// unknown week ends the search there rather than guessing.

import type { Temporal } from "./temporal";

/** How many weeks after this one the search looks at. */
export const PLAN_AHEAD_WEEKS = 8;

/**
 * The week to plan.
 *
 * @param thisWeek - This week's first day, by the household's week start.
 * @param plannedOf - Whether a week (by its first day) has a meal in a shown slot, or undefined where that isn't known.
 * @param weeks - How many weeks after this one to look at.
 * @returns The first unplanned week after this one; the week after the last one looked at when all are planned; or null
 *   when an unknown week comes first, so the caller stays on this week.
 */
export function weekToPlan(
  thisWeek: Temporal.PlainDate,
  plannedOf: (week: Temporal.PlainDate) => boolean | undefined,
  weeks = PLAN_AHEAD_WEEKS,
): Temporal.PlainDate | null {
  for (let ahead = 1; ahead <= weeks; ahead += 1) {
    const week = thisWeek.add({ days: 7 * ahead });
    const planned = plannedOf(week);
    if (planned === undefined) return null;
    if (!planned) return week;
  }
  return thisWeek.add({ days: 7 * (weeks + 1) });
}
