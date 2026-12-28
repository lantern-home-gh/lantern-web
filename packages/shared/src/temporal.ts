// temporal.ts: Temporal for every date and time in Lantern, and the Zod codecs that carry them over the wire.
// Instants travel as ISO 8601 in UTC ("2026-10-16T09:00:00Z") and calendar dates as "YYYY-MM-DD" (SPEC Section 5).

import { Temporal } from "temporal-polyfill";
import * as z from "zod";

export { Temporal };

/**
 * The current instant, to the millisecond: what Lantern uses for now, instead of `Temporal.Now.instant()`.
 *
 * NOTE: Bun's native Temporal (which temporal-polyfill hands back where one exists) has nanoseconds, against
 * milliseconds from the polyfill on Node. Storage keeps less (Prisma's `Date` has milliseconds), so an instant with
 * more precision differs from the same instant read back, and a write that answers with its own `now` would disagree
 * with the next read (#322). Flooring matches what converting to a `Date` does.
 *
 * @returns Now, with nothing below the millisecond.
 */
export function nowInstant(): Temporal.Instant {
  // eslint-disable-next-line no-restricted-syntax -- the one place that reads the clock at full precision.
  return Temporal.Now.instant().round({ smallestUnit: "millisecond", roundingMode: "floor" });
}

/**
 * A moment in time on the wire: ISO 8601 with a `Z` suffix. An offset such as `+02:00` is rejected so every client
 * sends the same representation, and an offset-less string is rejected because it has no meaning without a zone.
 * Decodes to a `Temporal.Instant`; encodes to the same string form.
 */
export const instantSchema = z.codec(z.iso.datetime(), z.instanceof(Temporal.Instant), {
  decode: (text) => Temporal.Instant.from(text),
  encode: (instant) => instant.toString(),
});

/**
 * A calendar date on the wire: `YYYY-MM-DD`, for all-day events, birthdays, and the like. Decodes to a
 * `Temporal.PlainDate` (and so rejects dates that don't exist, such as 2026-02-30); encodes to the same string form.
 */
export const plainDateSchema = z.codec(z.iso.date(), z.instanceof(Temporal.PlainDate), {
  decode: (text, context) => {
    try {
      return Temporal.PlainDate.from(text, { overflow: "reject" });
    } catch {
      context.issues.push({
        code: "invalid_format",
        format: "date",
        input: text,
        message: "Invalid date",
      });
      return z.NEVER;
    }
  },
  encode: (date) => date.toString(),
});

/**
 * A month on the wire: `YYYY-MM`, for the budget's months. Decodes to a `Temporal.PlainYearMonth`; encodes to the same
 * string form.
 */
export const yearMonthSchema = z.codec(
  z.string().regex(/^\d{4}-(?:0[1-9]|1[0-2])$/, "Expected a month as YYYY-MM"),
  z.instanceof(Temporal.PlainYearMonth),
  {
    decode: (text) => Temporal.PlainYearMonth.from(text),
    encode: (month) => month.toString(),
  },
);
