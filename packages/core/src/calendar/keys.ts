// keys.ts: the text keys that name one occurrence of a series: the original start, as a UTC instant for timed series
// and as a plain date for all-day ones. EXDATEs, override rows, and the API's `instance=` all use them.

import { Temporal } from "@app/shared";
import type { OriginalStart, When } from "./types";

/**
 * The key of an event's own start.
 *
 * @param when - When the event happens.
 * @returns `2026-10-16T09:00:00Z` for a timed event, `2026-10-16` for an all-day one.
 */
export function originalStartOf(when: When): OriginalStart {
  return when.allDay ? when.startDate.toString() : when.start.toString();
}

/**
 * Parses a key, checking it has the form the series needs.
 *
 * @param key - The text.
 * @param allDay - Whether the series is all-day (keys are dates) or timed (keys are instants).
 * @returns The key's value, or `null` for text of the wrong form.
 */
export function parseOriginalStart(
  key: string,
  allDay: boolean,
): Temporal.Instant | Temporal.PlainDate | null {
  try {
    if (allDay) {
      return /^\d{4}-\d{2}-\d{2}$/.test(key) ? Temporal.PlainDate.from(key) : null;
    }
    return key.endsWith("Z") ? Temporal.Instant.from(key) : null;
  } catch {
    return null;
  }
}

/**
 * The canonical text of a key, so `2026-10-16T09:00:00.000Z` and `2026-10-16T09:00:00Z` compare equal.
 *
 * @param key - The text as received.
 * @param allDay - Whether the series is all-day.
 * @returns The canonical text, or `null` for text of the wrong form.
 */
export function canonicalOriginalStart(key: string, allDay: boolean): OriginalStart | null {
  return parseOriginalStart(key, allDay)?.toString() ?? null;
}
