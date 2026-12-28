// route.ts: /api/v1/events/:id: one event row, and edits and deletes at every scope: one occurrence, this and
// following, or the whole series.

import { deleteEvent, getDb, getEvent, updateEvent } from "@app/core";
import {
  eventParamsSchema,
  eventScopeQuerySchema,
  eventUpdateSchema,
  type EventScopeQuery,
  type EventUpdate,
} from "@app/shared";
import { defineRoute, noContent } from "@/server/route";

export const dynamic = "force-dynamic";

interface Params {
  id: string;
}

/** One event as stored. Every signed-in member and every display may; 404 for an unknown or deleted id. */
export const GET = defineRoute<undefined, undefined, Params>({
  method: "GET",
  auth: "required",
  params: eventParamsSchema,
  handler: ({ principal, params }) => getEvent(getDb(), principal, params.id),
});

/**
 * Changes an event at a scope (`scope=this|following|all`, with `instance` for the first two). Admins, adults, and
 * displays allowed to edit events; 404, 400, 422 (including a bad `instance`), and 409 as for POST /events.
 */
export const PATCH = defineRoute<EventUpdate, EventScopeQuery, Params>({
  method: "PATCH",
  auth: "required",
  params: eventParamsSchema,
  query: eventScopeQuerySchema,
  body: eventUpdateSchema,
  handler: ({ principal, params, query, body }) =>
    updateEvent(getDb(), principal, params.id, body, query),
});

/**
 * Deletes at a scope and answers 204. Admins and adults, or a display with an adult's PIN (`records.delete`: 403
 * `pin_required` on a display without one, whatever its toggle); 404 when already gone.
 */
export const DELETE = defineRoute<undefined, EventScopeQuery, Params>({
  method: "DELETE",
  auth: "required",
  params: eventParamsSchema,
  query: eventScopeQuerySchema,
  handler: async ({ principal, params, query }) => {
    await deleteEvent(getDb(), principal, params.id, query);
    return noContent();
  },
});
