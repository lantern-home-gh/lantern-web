// new-date.ts: Date construction and static calls, which the Temporal rule must report; naming the type is allowed.

/** A record with a timestamp, as Prisma returns one. Naming the Date type is fine. */
export interface Stamped {
  at: Date;
}

/**
 * Reads the clock the banned ways.
 *
 * @returns The time as a Date and as milliseconds.
 */
export function now(): [Date, number] {
  const asDate = new Date();
  const asNumber = Date.now();
  return [asDate, asNumber];
}
