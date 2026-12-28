// taken-at.ts: when a photo was taken, from its EXIF: the camera's wall-clock time with the offset it recorded, or
// read on the household's wall clock when it recorded none.

// EXIF keeps a bare local date and time ("2031:07:14 16:20:05") and, since EXIF 2.31, its offset from UTC in
// OffsetTimeOriginal. exif-reader returns the bare time as a Date whose UTC fields hold that wall clock, so the fields
// are read back as a plain date-time: it never was an instant. Without an offset, the household's zone is the best
// guess, since a family's photos are mostly taken near home; around a DST change the earlier reading wins, as
// Temporal's "compatible" does. A date is a guess at best, so nothing a camera wrote may throw: an offset out of range
// gives the household's clock, and a time no zone can place gives the next date the EXIF holds, or none, never an
// error that would stop the photo's sync or approval for good (#1359).

import exifReader from "exif-reader";
import { Temporal } from "@app/shared";

/** An EXIF offset, "+02:00" or "-05:30": hours 00 to 23 and minutes 00 to 59, as Temporal takes them. */
const OFFSET = /^[+-](?:[01]\d|2[0-3]):[0-5]\d$/;

/** Dates before this are the placeholders some cameras write ("0000:00:00 00:00:00") or a clock never set. */
const EARLIEST_YEAR = 1900;

/**
 * The wall-clock time exif-reader read, or null for a missing or placeholder date.
 *
 * @param date - exif-reader's Date, its UTC fields the camera's wall clock.
 * @returns The plain date-time.
 */
function wallClock(date: unknown): Temporal.PlainDateTime | null {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) return null;
  if (date.getUTCFullYear() < EARLIEST_YEAR) return null;
  return new Temporal.PlainDateTime(
    date.getUTCFullYear(),
    date.getUTCMonth() + 1,
    date.getUTCDate(),
    date.getUTCHours(),
    date.getUTCMinutes(),
    date.getUTCSeconds(),
  );
}

/**
 * A wall-clock time as an instant in the first zone that can place it.
 *
 * @param local - The camera's wall-clock time.
 * @param zones - Offsets or IANA zones, in order.
 * @returns The instant, or null when none can (an instant past Temporal's range).
 * @throws Anything Temporal throws but a RangeError, which it isn't known to.
 */
function placed(local: Temporal.PlainDateTime, zones: readonly string[]): Temporal.Instant | null {
  for (const zone of zones) {
    try {
      return local.toZonedDateTime(zone, { disambiguation: "compatible" }).toInstant();
    } catch (error) {
      if (!(error instanceof RangeError)) throw error;
    }
  }
  return null;
}

/**
 * When a photo was taken: EXIF's DateTimeOriginal, or else DateTimeDigitized, each with its own offset when the
 * camera recorded one.
 *
 * @param exif - The photo's EXIF block, as sharp's `metadata()` gives it; undefined for a photo without one.
 * @param timeZone - The household's IANA zone, for a time recorded without an offset.
 * @returns The instant, or null when the photo doesn't say or its EXIF can't be read.
 */
export function takenAtFromExif(
  exif: Uint8Array | undefined,
  timeZone: string,
): Temporal.Instant | null {
  if (exif === undefined) return null;
  let tags: ReturnType<typeof exifReader>;
  try {
    tags = exifReader(Buffer.from(exif.buffer, exif.byteOffset, exif.byteLength));
  } catch {
    return null;
  }
  const candidates = [
    [tags.Photo?.DateTimeOriginal, tags.Photo?.OffsetTimeOriginal],
    [tags.Photo?.DateTimeDigitized, tags.Photo?.OffsetTimeDigitized],
  ] as const;
  for (const [date, offset] of candidates) {
    const local = wallClock(date);
    if (local === null) continue;
    const recorded = typeof offset === "string" ? offset.trim() : "";
    const instant = placed(local, OFFSET.test(recorded) ? [recorded, timeZone] : [timeZone]);
    if (instant !== null) return instant;
  }
  return null;
}
