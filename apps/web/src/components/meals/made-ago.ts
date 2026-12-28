// made-ago.ts: how long ago a recipe was last made, in the page's words ("yesterday", "2 weeks ago", "3 months ago"),
// counted in whole days from the household's today.

import type { Temporal } from "@app/shared";

/**
 * When a day was, relative to today: days within the last week, then weeks within the last month, then months within
 * the year, then years. Days read "today" and "yesterday"; the rest always have a number, since "last made last week"
 * reads badly.
 *
 * @param day - The day, not after today.
 * @param today - The household's today.
 * @param locale - The page's locale.
 * @returns Such as "yesterday" or "3 weeks ago".
 */
export function madeAgo(
  day: Temporal.PlainDate,
  today: Temporal.PlainDate,
  locale: string,
): string {
  const days = Math.max(0, day.until(today, { largestUnit: "days" }).days);
  if (days < 7) {
    return new Intl.RelativeTimeFormat(locale, { numeric: "auto" }).format(-days, "day");
  }
  const relative = new Intl.RelativeTimeFormat(locale, { numeric: "always" });
  if (days < 30) return relative.format(-Math.floor(days / 7), "week");
  const { years, months } = day.until(today, { largestUnit: "years" });
  // Thirty days that don't make a calendar month (31 January to 2 March, say) still read as a month.
  if (years === 0) return relative.format(-Math.max(1, months), "month");
  return relative.format(-years, "year");
}
