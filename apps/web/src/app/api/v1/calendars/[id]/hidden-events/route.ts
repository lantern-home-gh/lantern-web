// route.ts: GET /api/v1/calendars/:id/hidden-events: the imported events someone hid, for Settings to show again.

import { getDb, listHiddenEvents } from "@app/core";
import { calendarParamsSchema, type CalendarEvent } from "@app/shared";
import { defineRoute } from "@/server/route";

export const dynamic = "force-dynamic";

interface Params {
  id: string;
}

/**
 * Answers with the calendar's hidden series and single events, each once.
 *
 * @throws 401 without a session or device; 404 for an unknown or deleted calendar.
 */
export const GET = defineRoute<undefined, undefined, Params>({
  method: "GET",
  auth: "required",
  params: calendarParamsSchema,
  handler: ({ principal, params }): Promise<CalendarEvent[]> =>
    listHiddenEvents(getDb(), principal, params.id),
});
