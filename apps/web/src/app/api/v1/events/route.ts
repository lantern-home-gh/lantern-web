// route.ts: /api/v1/events: the occurrences in a range, and creating an event or series.

import { createEvent, getDb, listOccurrences } from "@app/core";
import {
  eventsQuerySchema,
  newEventSchema,
  type EventsQuery,
  type NewEvent,
  type Occurrence,
} from "@app/shared";
import { defineRoute, json } from "@/server/route";

export const dynamic = "force-dynamic";

/**
 * The occurrences overlapping `start` to `end` (half-open UTC instants, at most 400 days apart), optionally only
 * those with any of `members` (comma-separated ids). Every signed-in member and every display may.
 */
export const GET = defineRoute<undefined, EventsQuery>({
  method: "GET",
  auth: "required",
  query: eventsQuerySchema,
  handler: ({ principal, query }): Promise<Occurrence[]> =>
    listOccurrences(getDb(), principal, query),
});

/**
 * Creates an event and answers 201 with it. Admins, adults, and displays allowed to edit events; 400 for a body the
 * schema rejects, 422 for a shape the calendar refuses, 409 `exists` for an id already used.
 */
export const POST = defineRoute<NewEvent>({
  method: "POST",
  auth: "required",
  body: newEventSchema,
  handler: async ({ principal, body }) => json(await createEvent(getDb(), principal, body), 201),
});
