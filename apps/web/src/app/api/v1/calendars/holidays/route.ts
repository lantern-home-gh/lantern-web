// route.ts: POST /api/v1/calendars/holidays: a holiday calendar for a country, or a region of one.

import { createHolidayCalendar, getDb } from "@app/core";
import { newHolidayCalendarSchema, type NewHolidayCalendar } from "@app/shared";
import { defineRoute, json } from "@/server/route";

export const dynamic = "force-dynamic";

/**
 * Adds the calendar and answers 201. Admins only (403); 422 `unknown_country`, `unknown_region`, or `unknown_member`.
 * Side effects: as createHolidayCalendar, including `calendar` and `event` notices.
 */
export const POST = defineRoute<NewHolidayCalendar>({
  method: "POST",
  auth: "required",
  body: newHolidayCalendarSchema,
  handler: async ({ principal, body }) =>
    json(await createHolidayCalendar(getDb(), principal, body), 201),
});
