// schedule-time.ts: a timed event's time as the schedule view's cards show it: the times alone within a day, with each
// end's weekday and date when it runs across days.

import type { Temporal } from "@app/shared";

/**
 * A formatter for the times on the schedule's cards. Within one day on the household's clock a card shows the times
 * alone ("9:00 – 10:00 AM"). Across days it names each end's weekday and date as the event's detail does ("Mon, Nov
 * 2, 9:00 AM – Thu, Nov 5, 10:00 AM"): a range formatter that has only hours and minutes adds numeric dates by itself
 * once the days differ ("11/2/2026, 9:00 AM – …"), unlike every other date on screen.
 *
 * @param locale - The household locale.
 * @param timeZone - The household zone, whose days the range is measured in.
 * @param hourCycle - 12 or 24 hours.
 * @returns A function from an occurrence's start and end to its text.
 */
export function scheduleTimeFormatter(
  locale: string,
  timeZone: string,
  hourCycle: "h12" | "h24",
): (start: Temporal.Instant, end: Temporal.Instant) => string {
  const clock = {
    hour: "numeric",
    minute: "2-digit",
    hourCycle: hourCycle === "h12" ? "h12" : "h23",
    timeZone,
  } as const;
  const times = new Intl.DateTimeFormat(locale, clock);
  const dated = new Intl.DateTimeFormat(locale, {
    ...clock,
    weekday: "short",
    month: "short",
    day: "numeric",
  });
  return (start, end) => {
    const sameDay = start
      .toZonedDateTimeISO(timeZone)
      .toPlainDate()
      .equals(end.toZonedDateTimeISO(timeZone).toPlainDate());
    // Intl formats epoch milliseconds as it would a Date, so no Date is made here.
    return (sameDay ? times : dated).formatRange(start.epochMilliseconds, end.epochMilliseconds);
  };
}
