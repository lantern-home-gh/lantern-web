// hour-labels.ts: the time grid's hour labels, worded from the hour alone, so a day whose clocks change still labels
// each line by the wall-clock hour it stands for.

/** Milliseconds in an hour, to place each hour on UTC's clock from the epoch. */
const HOUR_MS = 60 * 60 * 1000;

/**
 * The labels down the time grid's side, one per hour line from midnight. Midnight's is empty, since it sits at the
 * grid's top edge.
 *
 * NOTE: the grid's lines are wall-clock hours, but `Intl` formats only instants. Formatting each hour on the household's
 * day in its zone made a spring-forward day's 2 AM line read "3 AM", since that day has no 2 AM (#1345). UTC skips no
 * hour, so each hour is formatted on its clock instead, which gives a plain time with no zone behind it.
 *
 * @param locale - The household locale.
 * @param hourCycle - 12 or 24 hours.
 * @returns 24 labels, midnight's first.
 */
export function hourLabels(locale: string, hourCycle: "h12" | "h24"): string[] {
  const format = new Intl.DateTimeFormat(locale, {
    hour: "numeric",
    hourCycle: hourCycle === "h12" ? "h12" : "h23",
    timeZone: "UTC",
  });
  return Array.from({ length: 24 }, (_, hour) => (hour === 0 ? "" : format.format(hour * HOUR_MS)));
}
