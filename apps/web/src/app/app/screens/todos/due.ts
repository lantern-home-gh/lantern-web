// due.ts: a to-do's due day: whether it is overdue, the order to-dos take (by day and time, undated to-dos last), and
// the short words for a day, relative to today in the household's zone.

import { Temporal, type ListItem } from "@app/shared";

type Due = Pick<ListItem, "dueDate" | "dueTime">;

/**
 * Whether a to-do is overdue: unchecked, with a day before today, or today with a time already past. A to-do due today
 * without a time stays due, not overdue, until the day is over.
 *
 * @param item - The to-do.
 * @param now - The household's wall clock now.
 * @returns Whether to mark it overdue.
 */
export function isOverdue(
  item: Due & Pick<ListItem, "checked">,
  now: Temporal.PlainDateTime,
): boolean {
  if (item.checked || item.dueDate === null) return false;
  const day = Temporal.PlainDate.compare(item.dueDate, now.toPlainDate());
  if (day !== 0) return day < 0;
  return (
    item.dueTime !== null &&
    Temporal.PlainTime.compare(Temporal.PlainTime.from(item.dueTime), now.toPlainTime()) < 0
  );
}

/**
 * Unchecked to-dos in due order: by day, then by time, a day's untimed to-dos first, and undated ones last. The sort
 * is stable, so to-dos that tie keep the order they came in: the board's.
 *
 * @param items - The items in board order.
 * @returns A sorted copy.
 */
export function byDue<Item extends Due>(items: readonly Item[]): Item[] {
  return [...items].sort((a, b) => {
    if (a.dueDate === null || b.dueDate === null) {
      if (a.dueDate === b.dueDate) return 0;
      return a.dueDate === null ? 1 : -1;
    }
    const day = Temporal.PlainDate.compare(a.dueDate, b.dueDate);
    if (day !== 0) return day;
    // `HH:MM` sorts as text; no time is "", before any.
    const [left, right] = [a.dueTime ?? "", b.dueTime ?? ""];
    return left < right ? -1 : left > right ? 1 : 0;
  });
}

/** The chip's words for the days next to today, in the reader's language. */
export interface NearDays {
  readonly yesterday: string;
  readonly today: string;
  readonly tomorrow: string;
}

/**
 * A to-do's due day as its chip shows it: Yesterday, Today, or Tomorrow; a weekday within the week either side; else a
 * date, with the year only when it isn't this one. A time follows the day.
 *
 * @param item - The to-do.
 * @param today - Today in the household's zone.
 * @param locale - The household's locale.
 * @param hourCycle - The household's clock.
 * @param words - The near days' words.
 * @returns Such as "Today 18:30", "Fri", or "24 Oct"; null without a due day.
 */
export function dueText(
  item: Due,
  today: Temporal.PlainDate,
  locale: string,
  hourCycle: "h12" | "h24",
  words: NearDays,
): string | null {
  if (item.dueDate === null) return null;
  const offset = today.until(item.dueDate, { largestUnit: "days" }).days;
  const day =
    offset === -1
      ? words.yesterday
      : offset === 0
        ? words.today
        : offset === 1
          ? words.tomorrow
          : Math.abs(offset) < 7
            ? item.dueDate.toLocaleString(locale, { weekday: "short" })
            : item.dueDate.toLocaleString(locale, {
                day: "numeric",
                month: "short",
                ...(item.dueDate.year === today.year ? {} : { year: "numeric" }),
              });
  if (item.dueTime === null) return day;
  const time = Temporal.PlainTime.from(item.dueTime).toLocaleString(locale, {
    hour: "numeric",
    minute: "2-digit",
    hourCycle: hourCycle === "h24" ? "h23" : "h12",
  });
  return `${day} ${time}`;
}
