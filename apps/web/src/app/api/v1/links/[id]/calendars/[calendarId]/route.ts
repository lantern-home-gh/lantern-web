// route.ts: PUT and DELETE /api/v1/links/:id/calendars/:calendarId: sharing one of the household's local calendars
// with a linked household, and stopping.

import { getDb, shareCalendar, unshareCalendar } from "@app/core";
import * as z from "zod";
import { defineRoute, noContent } from "@/server/route";

export const dynamic = "force-dynamic";

interface Params {
  id: string;
  calendarId: string;
}

const paramsSchema = z.object({ id: z.uuid(), calendarId: z.uuid() });

/**
 * Shares the calendar, repeatably (204); the worker pushes it within a minute. Admins only (403 otherwise); 404 for an
 * unknown link; 422 `not_shareable` for a calendar that isn't a live local one. Side effects: as shareCalendar.
 */
export const PUT = defineRoute<undefined, undefined, Params>({
  method: "PUT",
  auth: "required",
  params: paramsSchema,
  handler: async ({ principal, params }) => {
    await shareCalendar(getDb(), principal, params.id, params.calendarId);
    return noContent();
  },
});

/**
 * Stops sharing it, repeatably (204), and tells the other household to remove its copy. Admins only (403 otherwise).
 * Network calls and side effects: as unshareCalendar.
 */
export const DELETE = defineRoute<undefined, undefined, Params>({
  method: "DELETE",
  auth: "required",
  params: paramsSchema,
  handler: async ({ principal, params }) => {
    await unshareCalendar(getDb(), principal, params.id, params.calendarId);
    return noContent();
  },
});
