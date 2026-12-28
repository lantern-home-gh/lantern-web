// views.ts: the calendar's view state in the URL: which view, whether the day view is split by member, how many days
// the schedule shows, and how many weeks the multi-week view does; the days each view covers from the day in the URL.

// Where paging goes.

import { CALENDAR_VIEWS, startOfWeek, type CalendarView, type Temporal } from "@app/shared";

export { CALENDAR_VIEWS, type CalendarView };

/** `?view=`: the view; absent means the surface's default. */
export const VIEW_PARAM = "view";
/** `?split=1`: the day view shows a column per member. */
export const SPLIT_PARAM = "split";
/** `?days=`: how many days the schedule shows, 1 to 7; absent means the surface's default. */
export const DAYS_PARAM = "days";
/** The day counts the schedule's switcher offers. */
export const SCHEDULE_DAY_OPTIONS = [1, 3, 5, 7] as const;
export const MAX_SCHEDULE_DAYS = 7;
/** `?weeks=`: how many week rows the multi-week view shows, 2 to 4 (SPEC Section 8.4). */
export const WEEKS_PARAM = "weeks";
export const WEEK_OPTIONS = [2, 3, 4] as const;
export const DEFAULT_WEEKS = 3;
/** A month grid always has six rows, so every month fits and the grid never jumps. */
export const MONTH_ROWS = 6;

/**
 * The view named in the URL.
 *
 * @param value - The parameter.
 * @param fallback - The surface's default.
 * @returns The view, or the default for none or an unknown one.
 */
export function parseView(value: string | null, fallback: CalendarView): CalendarView {
  return CALENDAR_VIEWS.includes(value as CalendarView) ? (value as CalendarView) : fallback;
}

/**
 * The schedule's day count from the URL.
 *
 * @param value - The parameter.
 * @param fallback - The surface's default.
 * @returns The count, 1 to 7, or the default for none or an unusable one.
 */
export function parseDays(value: string | null, fallback: number): number {
  const days = value === null ? Number.NaN : Number.parseInt(value, 10);
  return Number.isInteger(days) && days >= 1 && days <= MAX_SCHEDULE_DAYS ? days : fallback;
}

/**
 * The multi-week view's row count from the URL.
 *
 * @param value - The parameter.
 * @returns The count, 2 to 4, or the default for none or an unusable one.
 */
export function parseWeeks(value: string | null): number {
  const weeks = value === null ? Number.NaN : Number.parseInt(value, 10);
  return WEEK_OPTIONS.includes(weeks as (typeof WEEK_OPTIONS)[number]) ? weeks : DEFAULT_WEEKS;
}

/**
 * The days a view covers: the week around the anchor, the anchor's day, the schedule's days from the anchor, the
 * six week rows from the start of the anchor's month, or the multi-week rows from the anchor's week.
 *
 * @param view - The view.
 * @param anchor - The day in the URL (or today).
 * @param weekStart - The household's first weekday, 0 for Sunday.
 * @param days - The schedule's day count.
 * @param weeks - The multi-week view's row count.
 * @returns The first day and how many.
 */
export function viewRange(
  view: CalendarView,
  anchor: Temporal.PlainDate,
  weekStart: number,
  days: number,
  weeks = DEFAULT_WEEKS,
): { first: Temporal.PlainDate; length: number } {
  switch (view) {
    case "week":
      return { first: startOfWeek(anchor, weekStart), length: 7 };
    case "day":
      return { first: anchor, length: 1 };
    case "schedule":
      return { first: anchor, length: days };
    case "month":
      return { first: startOfWeek(anchor.with({ day: 1 }), weekStart), length: MONTH_ROWS * 7 };
    case "multiweek":
      return { first: startOfWeek(anchor, weekStart), length: weeks * 7 };
  }
}

/**
 * The day the URL gets when paging: a month on from the first of the anchor's month, or the view's length in days
 * from its first day.
 *
 * @param view - The view.
 * @param anchor - The day in the URL (or today).
 * @param range - The view's days.
 * @param range.first - Its first day.
 * @param range.length - How many.
 * @param direction - 1 forward, -1 back.
 * @returns The new anchor.
 */
export function pagedAnchor(
  view: CalendarView,
  anchor: Temporal.PlainDate,
  range: { readonly first: Temporal.PlainDate; readonly length: number },
  direction: 1 | -1,
): Temporal.PlainDate {
  if (view === "month") return anchor.with({ day: 1 }).add({ months: direction });
  return range.first.add({ days: direction * range.length });
}
