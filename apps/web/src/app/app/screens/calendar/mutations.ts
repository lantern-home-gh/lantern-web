// mutations.ts: the writes the calendar screen makes through /api/v1/events, as queued writes
// (lib/offline-writes-events.ts): each shows at once and, made offline, waits and replays in order.

"use client";

import type { NewEventBody } from "@app/shared";
import { useOfflineWrite } from "@/lib/offline-writes";
import {
  EVENT_WRITES,
  withClientId,
  type CreateEventInput,
  type DeleteEventInput,
  type UpdateEventInput,
} from "@/lib/offline-writes-events";
import { reportEvent } from "@/lib/reports";

export type { ScopeInput } from "@/lib/offline-writes-events";

/**
 * Creates an event (`POST /events`) with an id minted here, so it can show, and be changed, before the server has it.
 *
 * @returns `mutateAsync(body)`, resolving once the event is saved or queued, and `isPending`.
 */
export function useCreateEvent() {
  const write = useOfflineWrite<CreateEventInput>(EVENT_WRITES.createEvent);
  return {
    isPending: write.isPending,
    mutateAsync: (body: NewEventBody) => {
      reportEvent({
        name: "calendar.event_added",
        fields: {
          allDay: body.when.allDay,
          repeats: body.rrule !== undefined && body.rrule !== null,
        },
      });
      return write.mutateAsync({ body: withClientId(body) });
    },
  };
}

/**
 * Changes an event (`PATCH /events/:id?scope=&instance=`): one occurrence, this and following, or the series.
 *
 * @returns `mutateAsync({ id, body, scope, instance })`, resolving once the change is saved or queued, and `isPending`.
 */
export function useUpdateEvent() {
  return useOfflineWrite<UpdateEventInput>(EVENT_WRITES.updateEvent);
}

/**
 * Deletes an event (`DELETE /events/:id?scope=&instance=`): one occurrence, this and following, or the series.
 *
 * @returns `mutateAsync({ id, scope, instance, title })`, resolving once the delete is saved or queued, and
 *   `isPending`. The title is for the notice if the server refuses it later.
 */
export function useDeleteEvent() {
  return useOfflineWrite<DeleteEventInput>(EVENT_WRITES.deleteEvent);
}
