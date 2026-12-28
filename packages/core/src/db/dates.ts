// dates.ts: the only place Date appears outside tests. Prisma hands over and accepts JavaScript Dates;
// everything above this file uses Temporal, so these convert at the edge of the database.

import { Temporal } from "@app/shared";

/**
 * A `timestamptz` column as an instant.
 *
 * @param value - What Prisma read.
 * @returns The same moment.
 */
export function toInstant(value: Date): Temporal.Instant {
  return Temporal.Instant.fromEpochMilliseconds(value.getTime());
}

/**
 * An instant as a value for a `timestamptz` column.
 *
 * @param instant - The moment.
 * @returns What Prisma writes.
 */
export function fromInstant(instant: Temporal.Instant): Date {
  return new Date(instant.epochMilliseconds);
}

/**
 * A `date` column as a calendar date. Prisma represents a `date` as midnight UTC of that day, so the ISO date part is
 * read directly: going through the process's local time could shift it by a day west of Greenwich.
 *
 * @param value - What Prisma read.
 * @returns The calendar date.
 */
export function toPlainDate(value: Date): Temporal.PlainDate {
  return Temporal.PlainDate.from(value.toISOString().slice(0, 10));
}

/**
 * A calendar date as a value for a `date` column: midnight UTC of that day, the representation Prisma reads back.
 * Worked out by Temporal rather than `Date.UTC`, which reads a year from 0 to 99 as 1900 to 1999, so a birthday typed
 * as 0019-05-03 would be saved as 1919-05-03.
 *
 * @param date - The calendar date.
 * @returns What Prisma writes.
 */
export function fromPlainDate(date: Temporal.PlainDate): Date {
  return new Date(date.toZonedDateTime("UTC").epochMilliseconds);
}
