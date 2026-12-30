// span.ts: the conservative UTC bounds stored on every event row (`span_start`, `span_end`) so a range query can skip
// events that can't overlap it without expanding every series. Exact filtering happens in expansion (expand.ts).

import { Temporal } from "@app/shared";
import ICAL from "ical.js";
import { iteratorOf, nextTime } from "./bounded-iterator";
import type { EventRecord, When } from "./types";

/** The bounds; `spanEnd` null means the series never ends. */
export interface Span {
  readonly spanStart: Temporal.Instant;
  readonly spanEnd: Temporal.Instant | null;
}

/** A day either side of an all-day event, so no household zone can put its days outside the bounds. */
const ALL_DAY_SLACK = Temporal.Duration.from({ hours: 24 });

/** How far a COUNT rule is walked to find its last occurrence before the bound is given up as open-ended. */
const MAX_COUNT_WALK = 10_000;

/**
 * Computes an event's bounds.
 *
 * @param event - The row: a single event, a series master, or an override.
 * @returns Its span. For a series, the end comes from UNTIL (plus the occurrence's length) or from walking a COUNT
 *   rule to its last occurrence; a rule with neither is open-ended.
 */
export function spanOf(event: Pick<EventRecord, "when" | "rrule">): Span {
  const spanStart = lowerBound(event.when);
  if (event.rrule === null) return { spanStart, spanEnd: upperBound(event.when) };
  const recur = ICAL.Recur.fromString(event.rrule);
  const length = lengthOf(event.when);
  if (recur.until !== null) {
    const { until } = recur;
    const lastStart = Temporal.Instant.from(
      `${pad(until.year, 4)}-${pad(until.month, 2)}-${pad(until.day, 2)}T${pad(until.isDate ? 23 : until.hour, 2)}:${pad(until.isDate ? 59 : until.minute, 2)}:${pad(until.isDate ? 59 : until.second, 2)}Z`,
    );
    // A day of slack covers an UNTIL given as a date, read in any zone.
    return { spanStart, spanEnd: lastStart.add(length).add(ALL_DAY_SLACK) };
  }
  if (recur.count === null) return { spanStart, spanEnd: null };
  const last = lastByCount(recur, event.when);
  return { spanStart, spanEnd: last === null ? null : last.add(length).add(ALL_DAY_SLACK) };
}

/**
 * The earliest instant an event can touch.
 *
 * @param when - Its time.
 * @returns The start, a day early for an all-day event.
 */
function lowerBound(when: When): Temporal.Instant {
  return when.allDay ? utcMidnight(when.startDate).subtract(ALL_DAY_SLACK) : when.start;
}

/**
 * The latest instant a single occurrence can touch.
 *
 * @param when - Its time.
 * @returns The end, a day late for an all-day event.
 */
function upperBound(when: When): Temporal.Instant {
  return when.allDay ? utcMidnight(when.endDate).add(ALL_DAY_SLACK) : when.end;
}

/**
 * How long one occurrence lasts, from its start.
 *
 * @param when - The master's time.
 * @returns The length; days for an all-day event.
 */
function lengthOf(when: When): Temporal.Duration {
  return when.allDay
    ? Temporal.Duration.from({
        hours: 24 * when.startDate.until(when.endDate, { largestUnit: "days" }).days,
      })
    : when.start.until(when.end);
}

/**
 * Walks a COUNT rule to its last occurrence, on the wall clock, and returns a bound for it in UTC.
 *
 * @param recur - The rule, with a COUNT.
 * @param when - The master's time.
 * @returns A UTC instant at or after the last occurrence's start, or `null` when the walk gave up.
 */
function lastByCount(recur: ICAL.Recur, when: When): Temporal.Instant | null {
  const first = when.allDay ? when.startDate : when.start.toZonedDateTimeISO(when.tzid);
  const iterator = iteratorOf(
    recur,
    ICAL.Time.fromData(
      when.allDay
        ? { year: first.year, month: first.month, day: first.day, isDate: true }
        : {
            year: first.year,
            month: first.month,
            day: first.day,
            hour: (first as Temporal.ZonedDateTime).hour,
            minute: (first as Temporal.ZonedDateTime).minute,
            second: (first as Temporal.ZonedDateTime).second,
            isDate: false,
          },
    ),
  );
  if (iterator === null) return null;
  let last: ICAL.Time | undefined;
  for (let walked = 0; walked < MAX_COUNT_WALK; walked += 1) {
    const next = nextTime(iterator);
    if (next === null) break;
    last = next;
  }
  if (last === undefined || !iterator.completed) return null;
  // Read as UTC wall clock, then a day of slack (added by the caller) covers any zone's offset.
  return Temporal.Instant.from(
    `${pad(last.year, 4)}-${pad(last.month, 2)}-${pad(last.day, 2)}T${pad(last.hour, 2)}:${pad(last.minute, 2)}:${pad(last.second, 2)}Z`,
  );
}

/**
 * Midnight UTC of a date.
 *
 * @param date - The date.
 * @returns The instant.
 */
function utcMidnight(date: Temporal.PlainDate): Temporal.Instant {
  return date.toZonedDateTime("UTC").toInstant();
}

/**
 * Zero-pads a number.
 *
 * @param value - The number.
 * @param width - The digits.
 * @returns The text.
 */
function pad(value: number, width: number): string {
  return String(value).padStart(width, "0");
}
