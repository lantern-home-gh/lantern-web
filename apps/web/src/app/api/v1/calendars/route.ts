// route.ts: GET and POST /api/v1/calendars: the household's local calendars, for the editor's picker and the Calendars
// settings.

import { createCalendar, getDb, listCalendars } from "@app/core";
import { newCalendarSchema, type Calendar, type NewCalendar } from "@app/shared";
import { defineRoute, json } from "@/server/route";

export const dynamic = "force-dynamic";

/** The local calendars in sort order. Every signed-in member and every display may. */
export const GET = defineRoute({
  method: "GET",
  auth: "required",
  handler: ({ principal }): Promise<Calendar[]> => listCalendars(getDb(), principal),
});

/** Adds a local calendar and answers 201. Admins only (403 `admin_only`); 422 for an unknown default member. */
export const POST = defineRoute<NewCalendar>({
  method: "POST",
  auth: "required",
  body: newCalendarSchema,
  handler: async ({ principal, body }) => json(await createCalendar(getDb(), principal, body), 201),
});
