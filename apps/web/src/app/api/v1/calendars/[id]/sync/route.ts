// route.ts: POST /api/v1/calendars/:id/sync: "Sync now" for a subscribed calendar, whatever its schedule.

import { getDb, syncCalendarNow } from "@app/core";
import { calendarParamsSchema, type Calendar } from "@app/shared";
import { defineRoute } from "@/server/route";

export const dynamic = "force-dynamic";

interface Params {
  id: string;
}

/**
 * Syncs and answers with the calendar and its sync status; a link that fails is a status, not an error.
 *
 * @throws 403 for anyone but an admin; 404 for an unknown, deleted, or local calendar.
 * Network calls: the link's server. Side effects: as syncCalendarNow.
 */
export const POST = defineRoute<undefined, undefined, Params>({
  method: "POST",
  auth: "required",
  params: calendarParamsSchema,
  handler: ({ principal, params }): Promise<Calendar> =>
    syncCalendarNow(getDb(), principal, params.id),
});
