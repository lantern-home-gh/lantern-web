// offline-window.ts: the stretch of the calendar a display keeps ready for when the server is gone: every occurrence
// from 7 days back to 30 days ahead, in one query that change notices keep current.

// A view whose range lies inside it starts from it, so paging through the month works offline without each range having
// been fetched.
"use client";

import {
  hashKey,
  useQuery,
  useQueryClient,
  type Query,
  type QueryClient,
  type QueryKey,
} from "@tanstack/react-query";
import { Temporal, apiFetch, occurrencesResponseSchema, type Occurrence } from "@app/shared";
import { useEffect } from "react";
import { useNow } from "./use-now";

/** Days the window reaches back and ahead of today (DSP-8). */
export const WINDOW_DAYS_BACK = 7;
export const WINDOW_DAYS_AHEAD = 30;

/**
 * The window's query key: under `event`, so every event notice refreshes it, with its bounds and the zone they're cut
 * in.
 *
 * @param start - The first instant, as ISO text.
 * @param end - The instant after the last.
 * @param timeZone - The household's zone.
 * @returns The key.
 */
export function windowKey(start: string, end: string, timeZone: string) {
  return ["event", "window", { start, end, timeZone }] as const;
}

/** The bounds a window's key holds. */
interface WindowBounds {
  readonly start: string;
  readonly end: string;
  readonly timeZone: string;
}

/**
 * Throws away every window but the one given, once that one has its answer. Each day makes a new window (its key holds
 * its bounds), and the old ones would otherwise stay cached and persisted for a week, never refetched, since nothing
 * watches them.
 *
 * @param client - The query client.
 * @param key - The window to keep.
 * Side effects: removes the other window queries from the cache, and so from the persisted cache at its next save.
 */
export function dropOtherWindows(client: QueryClient, key: QueryKey): void {
  const kept = hashKey(key);
  client.removeQueries({
    queryKey: ["event", "window"],
    predicate: (query) => hashKey(query.queryKey) !== kept,
  });
}

/**
 * Keeps the window fetched while mounted (the display shell). Today moves at midnight in the household's zone, and the
 * window with it; the day before's window stays until the new one has its answer, so a display that went offline
 * before midnight still has the days it holds.
 *
 * @param timeZone - The household's zone.
 * Side effects: one `/events` request for the window, again on every event notice; the older windows removed once
 *   it has its answer.
 */
export function useOfflineWindow(timeZone: string): void {
  const client = useQueryClient();
  const today = useNow(timeZone).toPlainDate();
  const start = today.subtract({ days: WINDOW_DAYS_BACK }).toZonedDateTime(timeZone).toInstant();
  // Through the 30th day ahead: the range is half-open, so it ends at the start of the 31st.
  const end = today
    .add({ days: WINDOW_DAYS_AHEAD + 1 })
    .toZonedDateTime(timeZone)
    .toInstant();
  const range = { start: start.toString(), end: end.toString() };
  const answered =
    useQuery<Occurrence[]>({
      queryKey: windowKey(range.start, range.end, timeZone),
      queryFn: ({ signal }) =>
        apiFetch(occurrencesResponseSchema, "/events", { query: range, signal }),
    }).data !== undefined;
  useEffect(() => {
    if (answered) dropOtherWindows(client, windowKey(range.start, range.end, timeZone));
  }, [client, answered, range.start, range.end, timeZone]);
}

/**
 * Whether a window holds a range whole.
 *
 * @param bounds - The window's bounds.
 * @param start - Where the range starts.
 * @param end - Where it ends.
 * @returns True when the range lies inside it.
 */
function holds(bounds: WindowBounds, start: Temporal.Instant, end: Temporal.Instant): boolean {
  return (
    Temporal.Instant.compare(start, Temporal.Instant.from(bounds.start)) >= 0 &&
    Temporal.Instant.compare(end, Temporal.Instant.from(bounds.end)) <= 0
  );
}

/**
 * A range's occurrences taken from a window, when one holds all of it. Among windows that do, the latest answer wins:
 * the day before's window may still be cached beside today's (see {@link useOfflineWindow}).
 *
 * @param client - The query client.
 * @param range - Half-open instants as ISO text, as `useOccurrences` asks for them.
 * @param range.start - Where the range starts.
 * @param range.end - Where it ends.
 * @returns The occurrences that overlap the range, with when the window was fetched; undefined without a window
 *   holding the range.
 */
export function fromWindow(
  client: QueryClient,
  range: { start: string; end: string },
): { readonly occurrences: Occurrence[]; readonly updatedAt: number } | undefined {
  const start = Temporal.Instant.from(range.start);
  const end = Temporal.Instant.from(range.end);
  const found = client
    .getQueryCache()
    .findAll({ queryKey: ["event", "window"] })
    .filter(
      (query) =>
        query.state.data !== undefined && holds(query.queryKey[2] as WindowBounds, start, end),
    )
    .reduce<Query | undefined>(
      (latest, query) =>
        latest === undefined || query.state.dataUpdatedAt > latest.state.dataUpdatedAt
          ? query
          : latest,
      undefined,
    );
  if (found === undefined) return undefined;
  const bounds = found.queryKey[2] as WindowBounds;
  const occurrences = (found.state.data as Occurrence[]).filter((occurrence) => {
    const { when } = occurrence;
    // An all-day event's dates span whole days in the household's zone; its end date is exclusive.
    const from = when.allDay
      ? when.startDate.toZonedDateTime(bounds.timeZone).toInstant()
      : when.start;
    const to = when.allDay ? when.endDate.toZonedDateTime(bounds.timeZone).toInstant() : when.end;
    return Temporal.Instant.compare(from, end) < 0 && Temporal.Instant.compare(to, start) > 0;
  });
  return { occurrences, updatedAt: found.state.dataUpdatedAt };
}
