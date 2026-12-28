// photo-day.ts: the day a photo was taken, or else added, in words on the household's clock: the line under it in the
// viewer, and the name of a photo without a caption.

import type { Temporal } from "@app/shared";

/** A photo as far as its day goes. */
export interface DatedPhoto {
  /** When it was taken, from its EXIF; null when it doesn't say. */
  readonly takenAt: Temporal.Instant | null;
  /** When it came into the library. */
  readonly createdAt: Temporal.Instant;
}

/**
 * The formatter for {@link photoDay}: the day, month, and year in the household's language and zone. Made once per
 * screen and shared by every tile, since making one per photo would be slow in a library of thousands.
 *
 * @param locale - The household's language, such as `en-GB`.
 * @param timeZone - The household's zone, so a photo taken late in the evening keeps the day it was taken there.
 * @returns The formatter.
 */
export function photoDayFormat(locale: string, timeZone: string): Intl.DateTimeFormat {
  return new Intl.DateTimeFormat(locale, {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone,
  });
}

/**
 * The day a photo was taken, or the day it was added when it doesn't say, as every photo comes from Immich (PHO-4).
 *
 * @param photo - The photo.
 * @param format - From {@link photoDayFormat}.
 * @returns The day in words, such as "4 July 2031".
 */
export function photoDay(photo: DatedPhoto, format: Intl.DateTimeFormat): string {
  return format.format((photo.takenAt ?? photo.createdAt).epochMilliseconds);
}
