// offline-writes-events.ts: event changes as queued writes.

// Creating, changing, and deleting events pause while the server is out of reach, replay in order after a reload, and
// show at once on the calendar, marked as waiting (docs/decisions/191-offline-writes.md). The queue itself is
// offline-writes.ts.
"use client";

import type { QueryClient } from "@tanstack/react-query";
import {
  apiFetch,
  eventSchema,
  eventWhenSchema,
  newUuidv7,
  type Calendar,
  type CalendarEvent,
  type EventScope,
  type EventUpdateBody,
  type NewEventBody,
  type Occurrence,
} from "@app/shared";
import * as z from "zod";
import { requestRefresh } from "./change-stream";
import { QUEUED_DEFAULTS, sendQueued, type Queued } from "./offline-writes";
import { queryKeys } from "./query-keys";

/** The event writes, by mutation key. Changing a key orphans writes queued under the old one. */
export const EVENT_WRITES = {
  createEvent: ["offline-write", "event", "create"],
  updateEvent: ["offline-write", "event", "update"],
  deleteEvent: ["offline-write", "event", "delete"],
} as const;

/** Which occurrences a change or a delete applies to; `instance` names one for `this` and `following`. */
export interface ScopeInput {
  readonly scope?: EventScope;
  readonly instance?: string;
}

export interface CreateEventInput {
  readonly body: NewEventBody;
}
/** `title` is for the notice if the server refuses it; the body carries one only when it changed. */
export type UpdateEventInput = {
  readonly id: string;
  readonly body: EventUpdateBody;
  readonly title?: string;
} & ScopeInput;
/** `title` is for the notice if the server refuses it; a delete's body has none. */
export type DeleteEventInput = { readonly id: string; readonly title?: string } & ScopeInput;

type CreateEventVariables = CreateEventInput & Queued;
type UpdateEventVariables = UpdateEventInput & Queued;
type DeleteEventVariables = DeleteEventInput & Queued;

/**
 * Registers what each event write does, so a write restored from the offline cache can run after a reload. Called
 * once per query client, before the cache is restored.
 *
 * @param client - The query client.
 */
export function registerEventWrites(client: QueryClient): void {
  // In one batch with the write's notice (`requestRefresh`).
  const settle = () => requestRefresh(client, [queryKeys.events.all]);
  client.setMutationDefaults<CalendarEvent, Error, CreateEventVariables>(EVENT_WRITES.createEvent, {
    ...QUEUED_DEFAULTS,
    mutationFn: (variables) =>
      sendQueued(variables, ({ headers, signal }) =>
        apiFetch(eventSchema, "/events", { method: "POST", body: variables.body, headers, signal }),
      ),
    onMutate: (variables) => {
      addOptimistic(client, variables.body);
    },
    onSettled: settle,
  });
  client.setMutationDefaults<CalendarEvent, Error, UpdateEventVariables>(EVENT_WRITES.updateEvent, {
    ...QUEUED_DEFAULTS,
    mutationFn: (variables) =>
      sendQueued(variables, ({ headers, signal }) =>
        apiFetch(eventSchema, `/events/${variables.id}`, {
          method: "PATCH",
          query: { scope: variables.scope ?? "all", instance: variables.instance },
          body: variables.body,
          headers,
          signal,
        }),
      ),
    onMutate: (variables) => {
      patchOptimistic(client, variables);
    },
    onSettled: settle,
  });
  client.setMutationDefaults<undefined, Error, DeleteEventVariables>(EVENT_WRITES.deleteEvent, {
    ...QUEUED_DEFAULTS,
    mutationFn: (variables) =>
      sendQueued(variables, ({ headers, signal }) =>
        apiFetch(z.undefined(), `/events/${variables.id}`, {
          method: "DELETE",
          query: { scope: variables.scope ?? "all", instance: variables.instance },
          headers,
          signal,
        }),
      ),
    onMutate: (variables) => {
      removeOptimistic(client, variables);
    },
    onSettled: settle,
  });
}

/** An occurrence the calendar shows before the server has it. */
type PendingOccurrence = Occurrence & { readonly pending: true };

/**
 * Whether an occurrence is waiting for the server, so the views can mark it.
 *
 * @param occurrence - The occurrence.
 * @returns True for one added or changed by a write still queued.
 */
export function isPendingOccurrence(occurrence: Occurrence): boolean {
  return (occurrence as Partial<PendingOccurrence>).pending === true;
}

/**
 * Applies a change to every cached list of occurrences: each view's range and a display's window.
 *
 * @param client - The query client.
 * @param change - From the occurrences cached to the ones to show.
 */
function eachOccurrenceList(
  client: QueryClient,
  change: (occurrences: Occurrence[]) => Occurrence[],
): void {
  for (const query of client.getQueryCache().findAll({ queryKey: queryKeys.events.all })) {
    const kind = query.queryKey[1];
    if ((kind !== "range" && kind !== "window") || !Array.isArray(query.state.data)) continue;
    client.setQueryData(query.queryKey, change(query.state.data as Occurrence[]));
  }
}

/**
 * Shows a new event at once. A repeating one shows its first occurrence; the rest arrive from the server.
 *
 * @param client - The query client.
 * @param body - The new event; its `id` was minted in the browser.
 */
function addOptimistic(client: QueryClient, body: NewEventBody): void {
  const { id } = body;
  const when = eventWhenSchema.safeParse(body.when);
  if (id === undefined || !when.success) return;
  const calendars = client.getQueryData<Calendar[]>(queryKeys.calendars.list);
  const calendar =
    calendars?.find((candidate) => candidate.id === body.calendarId) ?? calendars?.[0];
  const occurrence: PendingOccurrence = {
    eventId: id,
    calendarId: calendar?.id ?? id,
    sourceEventId: id,
    originalStart: when.data.allDay ? when.data.startDate.toString() : when.data.start.toString(),
    recurring: (body.rrule ?? null) !== null,
    title: body.title,
    description: body.description ?? null,
    location: body.location ?? null,
    when: when.data,
    memberIds: body.memberIds ?? calendar?.defaultMemberIds ?? [],
    color: calendar?.color ?? "slate",
    source: "local",
    pending: true,
  };
  eachOccurrenceList(client, (occurrences) => [...occurrences, occurrence]);
}

/**
 * Shows a change at once on the occurrences it reaches: the series for `all`, the one occurrence for `this`. "This
 * and following" waits for the server, which splits the series.
 *
 * @param client - The query client.
 * @param variables - The change.
 */
function patchOptimistic(client: QueryClient, variables: UpdateEventInput): void {
  const scope = variables.scope ?? "all";
  if (scope === "following") return;
  const when =
    variables.body.when === undefined ? undefined : eventWhenSchema.safeParse(variables.body.when);
  eachOccurrenceList(client, (occurrences) =>
    occurrences
      .map((occurrence) => {
        if (occurrence.eventId !== variables.id) return occurrence;
        if (scope === "this" && occurrence.originalStart !== variables.instance) return occurrence;
        const { body } = variables;
        const changed: PendingOccurrence = {
          ...occurrence,
          ...(body.title === undefined ? {} : { title: body.title }),
          ...(body.description === undefined ? {} : { description: body.description }),
          ...(body.location === undefined ? {} : { location: body.location }),
          ...(body.memberIds == null ? {} : { memberIds: body.memberIds }),
          // A new time moves a single event; a series' occurrences each keep their own day until the server says.
          ...(when?.success === true && !occurrence.recurring ? { when: when.data } : {}),
          pending: true,
        };
        // Hiding an imported series takes it off the calendar (CAL-7).
        return body.hidden === true ? null : changed;
      })
      .filter((occurrence): occurrence is Occurrence => occurrence !== null),
  );
}

/**
 * Takes deleted occurrences off at once: the series, this one, or this one and those after it.
 *
 * @param client - The query client.
 * @param variables - The delete.
 */
function removeOptimistic(client: QueryClient, variables: DeleteEventInput): void {
  const scope = variables.scope ?? "all";
  eachOccurrenceList(client, (occurrences) =>
    occurrences.filter((occurrence) => {
      if (occurrence.eventId !== variables.id) return true;
      if (scope === "all" || variables.instance === undefined) return false;
      if (scope === "this") return occurrence.originalStart !== variables.instance;
      // Original starts of one series compare in time order: all instants, or all dates.
      return occurrence.originalStart < variables.instance;
    }),
  );
}

/**
 * A new event's body with an id minted here, so the calendar can show it and later writes can name it before the
 * server has seen it.
 *
 * @param body - The editor's body.
 * @returns The body with an `id`.
 */
export function withClientId(body: NewEventBody): NewEventBody {
  return body.id === undefined ? { ...body, id: newUuidv7() } : body;
}
