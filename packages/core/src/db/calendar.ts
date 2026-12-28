// calendar.ts: mappers between the calendar tables and the domain records (calendar/types.ts): instants and dates
// become Temporal values, the two shapes of `when` fold into one field, and the span bounds are computed on the way in.

import { spanOf } from "../calendar/span";
import type { CalendarRecord, EventRecord, OriginalStart, When } from "../calendar/types";
import type { Prisma } from "../generated/prisma/client";
import { fromInstant, fromPlainDate, toInstant, toPlainDate } from "./dates";

/** What an event row is read with: its members' ids. */
export const eventInclude = {
  members: { select: { memberId: true } },
} as const satisfies Prisma.EventInclude;

/** What a calendar row is read with: its default members' ids. */
export const calendarInclude = {
  defaultMembers: { select: { memberId: true } },
  // A subscribed calendar's status for Settings; never the link.
  feed: { select: { host: true, intervalMinutes: true, lastSyncedAt: true, errorCode: true } },
} as const satisfies Prisma.CalendarInclude;

type EventRow = Prisma.EventGetPayload<{ include: typeof eventInclude }>;
type CalendarRow = Prisma.CalendarGetPayload<{ include: typeof calendarInclude }>;

/**
 * An event row as a domain record.
 *
 * @param row - The row, read with {@link eventInclude}.
 * @returns The record.
 * @throws Error for a row that breaks the shape the database's CHECK constraints enforce (it can't, short of a bug).
 */
export function toEventRecord(row: EventRow): EventRecord {
  return {
    id: row.id,
    calendarId: row.calendarId,
    uid: row.uid,
    recurrenceId: row.recurrenceId,
    sequence: row.sequence,
    title: row.title,
    description: row.description,
    location: row.location,
    when: toWhen(row),
    rrule: row.rrule,
    exdates: toExdates(row.exdates),
    membersManual: row.membersManual,
    memberIds: row.members.map((member) => member.memberId),
    source: row.source,
    hidden: row.hidden,
  };
}

/**
 * The columns that store a record's time, recurrence, and bounds, for a create or an update.
 *
 * @param event - The time and rule (and whether it's an override, for the bounds).
 * @returns The column values.
 */
export function toEventColumns(
  event: Pick<EventRecord, "when" | "rrule" | "exdates">,
): Pick<
  Prisma.EventUncheckedCreateInput,
  | "allDay"
  | "startAt"
  | "endAt"
  | "tzid"
  | "startDate"
  | "endDate"
  | "rrule"
  | "exdates"
  | "spanStart"
  | "spanEnd"
> {
  const span = spanOf(event);
  const { when } = event;
  return {
    allDay: when.allDay,
    startAt: when.allDay ? null : fromInstant(when.start),
    endAt: when.allDay ? null : fromInstant(when.end),
    tzid: when.allDay ? null : when.tzid,
    startDate: when.allDay ? fromPlainDate(when.startDate) : null,
    endDate: when.allDay ? fromPlainDate(when.endDate) : null,
    rrule: event.rrule,
    exdates: [...event.exdates],
    spanStart: fromInstant(span.spanStart),
    spanEnd: span.spanEnd === null ? null : fromInstant(span.spanEnd),
  };
}

/**
 * A calendar row as a domain record.
 *
 * @param row - The row, read with {@link calendarInclude}.
 * @returns The record.
 */
export function toCalendarRecord(row: CalendarRow): CalendarRecord {
  return {
    id: row.id,
    name: row.name,
    color: row.color,
    visible: row.visible,
    defaultMemberIds: row.defaultMembers.map((member) => member.memberId),
  };
}

/**
 * The two shapes of a row's time as one value.
 *
 * @param row - The row.
 * @returns The time.
 * @throws Error when the columns don't match `all_day`, which the CHECK constraint prevents.
 */
function toWhen(row: EventRow): When {
  if (row.allDay) {
    if (row.startDate === null || row.endDate === null) {
      throw new Error(`Event ${row.id}: all-day without dates.`);
    }
    return {
      allDay: true,
      startDate: toPlainDate(row.startDate),
      endDate: toPlainDate(row.endDate),
    };
  }
  if (row.startAt === null || row.endAt === null || row.tzid === null) {
    throw new Error(`Event ${row.id}: timed without instants or a zone.`);
  }
  return {
    allDay: false,
    start: toInstant(row.startAt),
    end: toInstant(row.endAt),
    tzid: row.tzid,
  };
}

/**
 * The EXDATE list from its JSON column.
 *
 * @param value - The column.
 * @returns The keys; anything that isn't a list of strings is read as none.
 */
function toExdates(value: Prisma.JsonValue): OriginalStart[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string")
    : [];
}

/**
 * Whether a stored event already holds these values, so an import can leave it alone (and not bump its sequence or
 * send a change notice).
 *
 * @param row - The stored event.
 * @param columns - The values to write: title, notes, location, and {@link toEventColumns}'s time and rule.
 * @returns True when writing them would change nothing.
 */
export function sameEventColumns(
  row: Pick<
    EventRow,
    | "title"
    | "description"
    | "location"
    | "allDay"
    | "tzid"
    | "rrule"
    | "startAt"
    | "endAt"
    | "startDate"
    | "endDate"
    | "exdates"
  >,
  columns: ReturnType<typeof toEventColumns> & {
    readonly title: string;
    readonly description: string | null;
    readonly location: string | null;
  },
): boolean {
  const time = (value: Date | string | null | undefined) =>
    value === null || value === undefined ? null : new Date(value).getTime();
  return (
    row.title === columns.title &&
    row.description === columns.description &&
    row.location === columns.location &&
    row.allDay === columns.allDay &&
    row.tzid === (columns.tzid ?? null) &&
    row.rrule === (columns.rrule ?? null) &&
    time(row.startAt) === time(columns.startAt) &&
    time(row.endAt) === time(columns.endAt) &&
    time(row.startDate) === time(columns.startDate) &&
    time(row.endDate) === time(columns.endDate) &&
    JSON.stringify(row.exdates) === JSON.stringify(columns.exdates)
  );
}
