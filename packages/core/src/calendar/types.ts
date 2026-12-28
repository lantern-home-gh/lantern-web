// types.ts: calendars and events as the domain sees them: instants, zoned wall-clock times, and plain dates are
// distinct Temporal types, so a timed event and an all-day event can't be mixed up.

import type { MealSlotKind, MemberColor, Temporal } from "@app/shared";

/**
 * The key of one occurrence of a series: its original start, as text. A UTC instant (`2026-10-16T09:00:00Z`) for a
 * timed series, a plain date (`2026-10-16`) for an all-day one. Used by EXDATEs, override rows (`recurrenceId`), and
 * the API's `instance=` parameter.
 */
export type OriginalStart = string;

/** When a timed event happens: instants, plus the zone its wall-clock times were authored in (CAL-8). */
export interface TimedWhen {
  readonly allDay: false;
  readonly start: Temporal.Instant;
  readonly end: Temporal.Instant;
  readonly tzid: string;
}

/** When an all-day event happens: calendar dates, the end exclusive, the same days everywhere. */
export interface AllDayWhen {
  readonly allDay: true;
  readonly startDate: Temporal.PlainDate;
  /** Exclusive: a one-day event ends the day after it starts. */
  readonly endDate: Temporal.PlainDate;
}

export type When = TimedWhen | AllDayWhen;

/** An event row: a single event, a series master (`rrule` set), or an override of one occurrence (`recurrenceId`). */
export interface EventRecord {
  readonly id: string;
  readonly calendarId: string;
  readonly uid: string;
  readonly recurrenceId: OriginalStart | null;
  readonly sequence: number;
  readonly title: string;
  readonly description: string | null;
  readonly location: string | null;
  readonly when: When;
  /** RFC 5545 RRULE without `DTSTART`, on series masters only. */
  readonly rrule: string | null;
  /** Original starts the series skips. */
  readonly exdates: readonly OriginalStart[];
  /** True once someone assigned members by hand; otherwise the calendar's defaults apply (CAL-2). */
  readonly membersManual: boolean;
  readonly memberIds: readonly string[];
  readonly source: "local" | "feed" | "email" | "ai" | "linked";
  /** Hidden from every view (CAL-7): imported events only, on every row of the series. */
  readonly hidden: boolean;
}

/** A calendar, as expansion needs it. */
export interface CalendarRecord {
  readonly id: string;
  readonly name: string;
  readonly color: MemberColor;
  readonly visible: boolean;
  readonly defaultMemberIds: readonly string[];
}

/** One occurrence of an event, as the calendar views show it. */
export interface Occurrence {
  readonly eventId: string;
  readonly calendarId: string;
  /** The row that produced it: the single event, the series master, or the override. */
  readonly sourceEventId: string;
  readonly originalStart: OriginalStart;
  /** Whether it belongs to a series (CAL-4 offers the edit scopes for these). */
  readonly recurring: boolean;
  readonly title: string;
  readonly description: string | null;
  readonly location: string | null;
  readonly when: When;
  /** The effective members (CAL-2): manual assignment, else the calendar's defaults. */
  readonly memberIds: readonly string[];
  /** The calendar's colour when there are no members; otherwise the first member's. Member markers come from `memberIds`. */
  readonly color: MemberColor;
  /**
   * The event's source, or `birthday`, `holiday`, `meal`, or `todo` for the virtual occurrences that no event row
   * backs.
   */
  readonly source: EventRecord["source"] | "birthday" | "holiday" | "meal" | "todo";
  /** For a meal (MEAL-5): its slot's kind and name, which the client words with the title ("Dinner: Tacos"). */
  readonly meal?: { readonly slotKind: MealSlotKind; readonly slotName: string | null };
  /** For a to-do (LST-8): the list it is on, which the detail opens. */
  readonly todo?: { readonly listId: string };
}

/** A half-open window of time, `[start, end)`. */
export interface InstantRange {
  readonly start: Temporal.Instant;
  readonly end: Temporal.Instant;
}
