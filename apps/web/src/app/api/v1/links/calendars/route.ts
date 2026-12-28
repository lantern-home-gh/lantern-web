// route.ts: POST /api/v1/links/calendars: a linked household's push of a calendar it shares, signed; kept here in a
// linked calendar.

import {
  getDb,
  linkKeyLookup,
  parseLinkedBody,
  readLinkedRequest,
  receiveSharedCalendar,
  sharedCalendarSchema,
} from "@app/core";
import { defineRoute, noContent } from "@/server/route";

export const dynamic = "force-dynamic";

/**
 * Keeps the pushed calendar's events (204). Public, but signed: 401 with `LINK_REFUSALS`' code for a request
 * unsigned, forged, stale, replayed, or for an unknown link; 422 `invalid_push` for a body that isn't a calendar. Side effects: as
 * receiveSharedCalendar.
 */
export const POST = defineRoute({
  method: "POST",
  auth: "public",
  handler: async ({ request }) => {
    const db = getDb();
    const { linkId, body } = await readLinkedRequest(db, request, linkKeyLookup(db));
    const push = parseLinkedBody(body, sharedCalendarSchema);
    await receiveSharedCalendar(db, linkId, push);
    return noContent();
  },
});
