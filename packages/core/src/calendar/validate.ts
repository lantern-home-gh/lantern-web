// validate.ts: the consistency rules every event row satisfies, checked before a write so the database's CHECK
// constraints are the last line, not the first.

// All-day events have dates and timed events have instants with a zone, ends come after starts, overrides carry no
// rule, rules parse, and EXDATEs and an override's original start have the series' key form.

import { Temporal, isTimeZone } from "@app/shared";
import ICAL from "ical.js";
import { ValidationFailedError } from "../errors";
import { parseOriginalStart } from "./keys";
import type { EventRecord, When } from "./types";

/** The rule frequencies M1's editor produces; anything else is refused until a screen can show it. */
const FREQUENCIES = new Set(["DAILY", "WEEKLY", "MONTHLY", "YEARLY"]);

/**
 * Checks an event's shape, recurrence, and exceptions.
 *
 * @param event - What is about to be written.
 * @param seriesAllDay - Whether the series is all-day, which fixes the form of its keys; by default the event's own
 *   kind, which is right for a master or a single event. An override passes its master's: it may be switched to or
 *   from all-day on its own, but its original start still names an occurrence of the series as the series keys them.
 * @throws ValidationFailedError, with a code naming the rule broken: `end_before_start`, `invalid_timezone`,
 *   `override_with_rrule`, `invalid_recurrence_id`, `invalid_rrule`, `invalid_exdate`.
 */
export function assertEventShape(
  event: Pick<EventRecord, "when" | "rrule" | "recurrenceId" | "exdates">,
  seriesAllDay: boolean = event.when.allDay,
): void {
  assertWhen(event.when);
  if (event.recurrenceId !== null && event.rrule !== null) {
    throw new ValidationFailedError(
      "An override can't have a recurrence rule.",
      "override_with_rrule",
    );
  }
  if (
    event.recurrenceId !== null &&
    parseOriginalStart(event.recurrenceId, seriesAllDay) === null
  ) {
    throw new ValidationFailedError(
      "The original start has the wrong form.",
      "invalid_recurrence_id",
    );
  }
  if (event.rrule !== null) assertRrule(event.rrule);
  for (const exdate of event.exdates) {
    if (parseOriginalStart(exdate, seriesAllDay) === null) {
      throw new ValidationFailedError(
        `"${exdate}" is not a valid exception date.`,
        "invalid_exdate",
      );
    }
  }
}

/**
 * Checks a time: the end after the start, and a known zone.
 *
 * @param when - The time.
 * @throws ValidationFailedError (`end_before_start`, `invalid_timezone`).
 */
export function assertWhen(when: When): void {
  if (when.allDay) {
    if (Temporal.PlainDate.compare(when.endDate, when.startDate) <= 0) {
      throw new ValidationFailedError(
        "An all-day event ends after the day it starts.",
        "end_before_start",
      );
    }
    return;
  }
  if (Temporal.Instant.compare(when.end, when.start) <= 0) {
    throw new ValidationFailedError("An event ends after it starts.", "end_before_start");
  }
  if (!isTimeZone(when.tzid)) {
    throw new ValidationFailedError(`"${when.tzid}" is not a time zone.`, "invalid_timezone");
  }
}

/**
 * Checks a recurrence rule parses and uses a frequency the app can show.
 *
 * @param rrule - RFC 5545 RRULE text without `DTSTART`.
 * @throws ValidationFailedError (`invalid_rrule`).
 */
export function assertRrule(rrule: string): void {
  let recur: ICAL.Recur;
  try {
    recur = ICAL.Recur.fromString(rrule);
  } catch {
    throw new ValidationFailedError("The recurrence rule can't be read.", "invalid_rrule");
  }
  if (!FREQUENCIES.has(recur.freq)) {
    throw new ValidationFailedError("Repeat daily, weekly, monthly, or yearly.", "invalid_rrule");
  }
  if (recur.count !== null && recur.until !== null) {
    throw new ValidationFailedError(
      "A rule ends after a count or on a date, not both.",
      "invalid_rrule",
    );
  }
}
