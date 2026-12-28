// mutations.ts: the writes the Calendars settings make through /api/v1/calendars. Each one carries an
// Idempotency-Key and refreshes the calendars and the events (whose colours and visibility follow the calendar).

"use client";

import {
  apiFetch,
  calendarSchema,
  type Calendar,
  type CalendarUpdateBody,
  type NewCalendarBody,
  type NewHolidayCalendarBody,
  type SubscribeCalendarBody,
} from "@app/shared";
import * as z from "zod";
import { useApiMutation } from "@/lib/api-mutation";

/**
 * Adds a calendar (`POST /calendars`).
 *
 * @returns The mutation; its input is the body.
 */
export function useCreateCalendar() {
  return useApiMutation(
    (body: NewCalendarBody, headers): Promise<Calendar> =>
      apiFetch(calendarSchema, "/calendars", { method: "POST", body, headers }),
    ["calendar", "event"],
  );
}

/**
 * Adds a holiday calendar (`POST /calendars/holidays`, CAL-9).
 *
 * @returns The mutation; its input is the body.
 */
export function useCreateHolidayCalendar() {
  return useApiMutation(
    (body: NewHolidayCalendarBody, headers): Promise<Calendar> =>
      apiFetch(calendarSchema, "/calendars/holidays", { method: "POST", body, headers }),
    ["calendar", "event"],
  );
}

/**
 * Changes a calendar (`PATCH /calendars/:id`).
 *
 * @returns The mutation; its input is the id and the PATCH body.
 */
export function useUpdateCalendar() {
  return useApiMutation(
    ({ id, body }: { id: string; body: CalendarUpdateBody }, headers): Promise<Calendar> =>
      apiFetch(calendarSchema, `/calendars/${id}`, { method: "PATCH", body, headers }),
    ["calendar", "event"],
  );
}

/**
 * Deletes a calendar and its events (`DELETE /calendars/:id`).
 *
 * @returns The mutation; its input is the id.
 */
export function useDeleteCalendar() {
  return useApiMutation(
    ({ id }: { id: string }, headers) =>
      apiFetch(z.undefined(), `/calendars/${id}`, { method: "DELETE", headers }),
    ["calendar", "event"],
  );
}

/**
 * Subscribes to a calendar by its link (`POST /calendars/subscribe`); the server fetches it first, so a link that
 * doesn't work fails with its reason.
 *
 * @returns The mutation; its input is the name, colour, link, and usual members.
 */
export function useSubscribeCalendar() {
  return useApiMutation(
    (body: SubscribeCalendarBody, headers): Promise<Calendar> =>
      apiFetch(calendarSchema, "/calendars/subscribe", { method: "POST", body, headers }),
    ["calendar", "event"],
  );
}

/**
 * "Sync now" for a subscribed calendar (`POST /calendars/:id/sync`).
 *
 * @returns The mutation; its input is the calendar's id. It resolves with the calendar's new status.
 */
export function useSyncCalendar() {
  return useApiMutation(
    ({ id }: { id: string }, headers): Promise<Calendar> =>
      apiFetch(calendarSchema, `/calendars/${id}/sync`, { method: "POST", headers }),
    ["calendar", "event"],
  );
}
