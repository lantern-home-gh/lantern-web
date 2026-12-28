// overdue-day.ts: the day an overdue chore was due, as its chip words it: the weekday within the last six days, and
// the month and day too further back, so two Thursdays a week apart don't read the same.

import type { Temporal } from "@app/shared";

/** The most days back a weekday alone names a day unmistakably: a week back it's the same weekday as today. */
export const WEEKDAY_ONLY_DAYS = 6;

/**
 * The day an owed time was due, in words.
 *
 * @param date - The day it was due.
 * @param today - The household's today.
 * @param locale - The locale to word it in.
 * @returns The short weekday ("Thu") up to six days back, or the weekday, month, and day ("Thu, Mar 6") before that.
 */
export function overdueDay(
  date: Temporal.PlainDate,
  today: Temporal.PlainDate,
  locale: string,
): string {
  const back = date.until(today, { largestUnit: "days" }).days;
  // Worded in UTC, which only carries the plain date: the day is the household's already.
  const format = new Intl.DateTimeFormat(locale, {
    weekday: "short",
    ...(back <= WEEKDAY_ONLY_DAYS ? {} : { month: "short", day: "numeric" }),
    timeZone: "UTC",
  });
  return format.format(date.toZonedDateTime("UTC").epochMilliseconds);
}
