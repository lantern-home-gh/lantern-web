// route.ts: PATCH and DELETE /api/v1/calendars/:id: one local calendar's name, colour, order, visibility, and default
// members, and its deletion with its events.

import { deleteCalendar, getDb, updateCalendar } from "@app/core";
import { calendarParamsSchema, calendarUpdateSchema, type CalendarUpdate } from "@app/shared";
import { defineRoute, noContent } from "@/server/route";

export const dynamic = "force-dynamic";

interface Params {
  id: string;
}

/** Changes a calendar; `sortOrder` is the position wanted. Admins only; 404 for a calendar that isn't local or live. */
export const PATCH = defineRoute<CalendarUpdate, undefined, Params>({
  method: "PATCH",
  auth: "required",
  params: calendarParamsSchema,
  body: calendarUpdateSchema,
  handler: ({ principal, params, body }) => updateCalendar(getDb(), principal, params.id, body),
});

/** Deletes a calendar and its events and answers 204. Admins only; 409 `last_calendar` for the last one. */
export const DELETE = defineRoute<undefined, undefined, Params>({
  method: "DELETE",
  auth: "required",
  params: calendarParamsSchema,
  handler: async ({ principal, params }) => {
    await deleteCalendar(getDb(), principal, params.id);
    return noContent();
  },
});
