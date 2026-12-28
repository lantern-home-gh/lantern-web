// calendar-address.ts: where an address from before Home goes. The calendar was the app's `/app` and a display's bare
// `/display`, with its view in the query; both are Home now (docs/decisions/496-app-home.md).

import { DAYS_PARAM, SPLIT_PARAM, VIEW_PARAM, WEEKS_PARAM } from "@/app/app/screens/calendar/views";
import { DATE_PARAM } from "./date-param";

/**
 * The calendar's own query parameters. The member filter isn't one: on a display every tab keeps it, Home included.
 */
export const CALENDAR_PARAMS = [VIEW_PARAM, SPLIT_PARAM, DAYS_PARAM, WEEKS_PARAM, DATE_PARAM];

/**
 * The calendar's address for a surface's root with the calendar's view in its query, which was the calendar's
 * address before Home.
 *
 * @param search - The root's query, with its `?`, or empty.
 * @param calendarPath - The calendar's path on the surface.
 * @returns The calendar's address with the same query, or null when the query isn't the calendar's.
 */
export function movedCalendarAddress(search: string, calendarPath: string): string | null {
  const params = new URLSearchParams(search);
  return CALENDAR_PARAMS.some((name) => params.has(name)) ? `${calendarPath}${search}` : null;
}
