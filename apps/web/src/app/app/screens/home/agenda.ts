// agenda.ts: what Home's agenda card shows: today's events and the next few days', from the occurrences the calendar
// fetches, less the meals and to-dos that have cards of their own.

import { Temporal, type Occurrence } from "@app/shared";
import { onDay } from "@/components/calendar/agenda";

/**
 * The days after today the week ahead shows by default: "the next few days" (SPEC Section 8.3). On Home the card's rows
 * decide (`agendaDaysAhead`); the screensaver keeps these.
 */
export const AHEAD_DAYS = 3;

/** A day of the week ahead, with its occurrences in order. */
export interface AheadDay {
  readonly day: Temporal.PlainDate;
  readonly occurrences: readonly Occurrence[];
}

/**
 * The range the card reads: today through the week ahead, as the half-open instants `/events` takes. On a display it
 * lies inside the offline window, so the card starts from the window's copy (DSP-8).
 *
 * @param today - Today, by the household's clock.
 * @param timeZone - The household's zone.
 * @param ahead - The days after today it reads.
 * @returns The range.
 */
export function agendaRange(
  today: Temporal.PlainDate,
  timeZone: string,
  ahead = AHEAD_DAYS,
): { readonly start: string; readonly end: string } {
  return {
    start: today.toZonedDateTime(timeZone).toInstant().toString(),
    end: today
      .add({ days: ahead + 1 })
      .toZonedDateTime(timeZone)
      .toInstant()
      .toString(),
  };
}

/**
 * The occurrences the agenda shows. Meals and to-dos have cards of their own on Home, so they're left out here; on a
 * display, so is an event whose members are all hidden from it, as on its calendar, an event without members being the
 * household's and staying. The header's member chips narrow it as they narrow the calendar: to the events of the
 * members left on.
 *
 * @param occurrences - The range's occurrences.
 * @param visibleMemberIds - The members a display shows, or null for everyone.
 * @param chips - The members the header's chips leave on, or null when none is turned off.
 * @returns Those the agenda shows, in the order given.
 */
export function agendaOccurrences(
  occurrences: readonly Occurrence[],
  visibleMemberIds: ReadonlySet<string> | null,
  chips: ReadonlySet<string> | null = null,
): Occurrence[] {
  return occurrences.filter(
    (occurrence) =>
      occurrence.source !== "meal" &&
      occurrence.source !== "todo" &&
      (visibleMemberIds === null ||
        occurrence.memberIds.length === 0 ||
        occurrence.memberIds.some((id) => visibleMemberIds.has(id))) &&
      (chips === null || occurrence.memberIds.some((id) => chips.has(id))),
  );
}

/**
 * The week ahead: each of the days after today with its occurrences, all-day ones first, then by start.
 *
 * @param occurrences - The agenda's occurrences.
 * @param today - Today, by the household's clock.
 * @param timeZone - The household's zone, which cuts the days.
 * @param ahead - How many days after today.
 * @returns The days, in order.
 */
export function aheadDays(
  occurrences: readonly Occurrence[],
  today: Temporal.PlainDate,
  timeZone: string,
  ahead = AHEAD_DAYS,
): AheadDay[] {
  return Array.from({ length: ahead }, (_, index) => {
    const day = today.add({ days: index + 1 });
    return { day, occurrences: onDay(occurrences, day, timeZone) };
  });
}
