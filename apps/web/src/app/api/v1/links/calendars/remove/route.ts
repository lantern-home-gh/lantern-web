// route.ts: POST /api/v1/links/calendars/remove: a linked household no longer sharing a calendar, signed; its copy here
// goes.

import {
  getDb,
  linkKeyLookup,
  parseLinkedBody,
  readLinkedRequest,
  removeLinkedCalendars,
  unsharedCalendarSchema,
} from "@app/core";
import { defineRoute, noContent } from "@/server/route";

export const dynamic = "force-dynamic";

/**
 * Removes the linked calendar and its events (204). Public, but signed: 401 with `LINK_REFUSALS`' code as for every
 * signed route; 422 `invalid_push` for a body that isn't a calendar's id. Side effects: as removeLinkedCalendars.
 */
export const POST = defineRoute({
  method: "POST",
  auth: "public",
  handler: async ({ request }) => {
    const db = getDb();
    const { linkId, body } = await readLinkedRequest(db, request, linkKeyLookup(db));
    const { calendarId } = parseLinkedBody(body, unsharedCalendarSchema);
    await db.$transaction((tx) => removeLinkedCalendars(tx, linkId, calendarId));
    return noContent();
  },
});
