// date-param.ts: the day a screen shows, kept in the URL as `?date=YYYY-MM-DD` and left out for today, so a reloaded
// or shared link opens on the same day.

import { Temporal } from "@app/shared";

/** The query parameter holding the day. */
export const DATE_PARAM = "date";

/**
 * The day in the URL.
 *
 * @param value - The parameter.
 * @returns The day, or `null` for none or an unreadable one.
 */
export function parseDateParam(value: string | null): Temporal.PlainDate | null {
  if (value === null) return null;
  try {
    return Temporal.PlainDate.from(value);
  } catch {
    return null;
  }
}

/**
 * Puts a day in a query: today, or none, takes the parameter out.
 *
 * @param search - The query to change.
 * @param day - The day, or null.
 * @param today - Today, in the household's zone.
 */
export function setDateParam(
  search: URLSearchParams,
  day: Temporal.PlainDate | null,
  today: Temporal.PlainDate,
): void {
  if (day === null || day.equals(today)) search.delete(DATE_PARAM);
  else search.set(DATE_PARAM, day.toString());
}

/**
 * A path carrying a query's day on, for a page that leads back to the day it was opened from, as the Meals week's
 * template and slot pages lead back to the week being planned.
 *
 * @param path - The path, without a query.
 * @param search - The query to take the day from.
 * @returns The path, with `?date=` when the query holds a readable day.
 */
export function withDateParam(path: string, search: Pick<URLSearchParams, "get">): string {
  const day = parseDateParam(search.get(DATE_PARAM));
  return day === null ? path : `${path}?${DATE_PARAM}=${day.toString()}`;
}
