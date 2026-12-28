// week-pages.ts: the Recap and History pages' weeks, as plain functions: the week a page shows, its range in words,
// and when a missed chore was due.

import { Temporal, startOfWeek } from "@app/shared";

/** A week, its first and last days. */
export interface Week {
  readonly start: Temporal.PlainDate;
  readonly end: Temporal.PlainDate;
}

/**
 * The week some weeks before the household's current one. A page keeps how far back it is rather than the first day,
 * and works the day out on each render from the household's week start as it stands now, so a page opened before the
 * household had loaded doesn't stay cut at the Sunday it fell back to, and "this week" moves on at midnight.
 *
 * @param today - The household's today.
 * @param weekStart - The household's week start, 0 = Sunday to 6 = Saturday.
 * @param back - How many weeks back: 0 for this one.
 * @returns The week's first and last days.
 */
export function pagedWeek(today: Temporal.PlainDate, weekStart: number, back: number): Week {
  const start = startOfWeek(today, weekStart).subtract({ weeks: back });
  return { start, end: start.add({ days: 6 }) };
}

/**
 * The week a page names in its header: the one the server answered for, once it has, since it cuts the week by the
 * household's week start itself; until then, the one asked for.
 *
 * @param asked - The week the page asked for.
 * @param answered - The server's answer for it, or undefined while none has come.
 * @returns The week to name.
 */
export function shownWeek(asked: Week, answered: Week | undefined): Week {
  return answered ?? asked;
}

/**
 * A week's range in words, such as "Mar 9 – 15", in the household's locale.
 *
 * @param locale - The household's locale.
 * @param week - The week.
 * @returns Its first and last days as one range.
 */
export function weekRange(locale: string, week: Week): string {
  // Plain dates are formatted as UTC midnights in UTC, so no zone moves them to another day.
  return new Intl.DateTimeFormat(locale, {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  }).formatRange(
    week.start.toZonedDateTime("UTC").epochMilliseconds,
    week.end.toZonedDateTime("UTC").epochMilliseconds,
  );
}

/**
 * Words for when a missed chore was due: its weekday, with its time on the household's clock when it had one, in one
 * format, so the locale orders and joins them and the household's hour cycle holds.
 *
 * @param locale - The household's locale.
 * @param hourCycle - The household's clock: `h23` for 24-hour, `h12` for 12-hour.
 * @returns A function from a day and an `HH:MM` time, or null for an untimed chore, to its words.
 */
export function dueWords(
  locale: string,
  hourCycle: "h12" | "h23",
): (date: Temporal.PlainDate, time: string | null) => string {
  const day = new Intl.DateTimeFormat(locale, { weekday: "short", timeZone: "UTC" });
  const dayAndTime = new Intl.DateTimeFormat(locale, {
    weekday: "short",
    hour: "numeric",
    minute: "2-digit",
    hourCycle,
    timeZone: "UTC",
  });
  return (date, time) =>
    time === null
      ? day.format(date.toZonedDateTime("UTC").epochMilliseconds)
      : dayAndTime.format(
          date.toPlainDateTime(Temporal.PlainTime.from(time)).toZonedDateTime("UTC")
            .epochMilliseconds,
        );
}
