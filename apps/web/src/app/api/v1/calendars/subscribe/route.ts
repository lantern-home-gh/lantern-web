// route.ts: POST /api/v1/calendars/subscribe: an admin subscribes to a calendar by its link, Apple's iCloud public link
// first. Lantern fetches the link before saving, so one that doesn't work is refused with its reason.

import { getDb, subscribeCalendar } from "@app/core";
import { subscribeCalendarSchema, type Calendar, type SubscribeCalendar } from "@app/shared";
import { defineRoute } from "@/server/route";

export const dynamic = "force-dynamic";

/**
 * Subscribes and answers 201 with the new calendar.
 *
 * @throws 403 for anyone but an admin; 422 with the feed's code (`not_found`, `not_calendar`, `invalid_link`, ...)
 *   when the link doesn't work, or `unknown_member`.
 * Network calls: the link's server. Side effects: as subscribeCalendar.
 */
export const POST = defineRoute<SubscribeCalendar>({
  method: "POST",
  auth: "required",
  body: subscribeCalendarSchema,
  handler: async ({ principal, body }): Promise<Response> => {
    const calendar: Calendar = await subscribeCalendar(getDb(), principal, body);
    return Response.json(calendar, { status: 201 });
  },
});
