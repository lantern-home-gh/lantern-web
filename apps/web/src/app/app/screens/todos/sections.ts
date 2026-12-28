// sections.ts: the To-dos page's due headings, on the household's wall clock: Overdue, Today, Tomorrow, each of the
// five days after (the rest of the week), Later, and No date, and the chip a to-do shows under its heading.

import { Temporal, type ListItem } from "@app/shared";
import { byDue, dueText, isOverdue, type NearDays } from "./due";

/** Which heading a to-do falls under. */
export type SectionKind = "overdue" | "today" | "tomorrow" | "day" | "later" | "none";

/** A heading and its to-dos. */
export interface DueSection<Item> {
  /** Unique within the page: the kind, or the day for a day heading. */
  readonly key: string;
  readonly kind: SectionKind;
  /** The day it stands for: today, tomorrow, or a day heading's; null for Overdue, Later, and No date. */
  readonly date: Temporal.PlainDate | null;
  readonly items: readonly Item[];
}

type DueItem = Pick<ListItem, "dueDate" | "dueTime" | "checked">;

/** The days after tomorrow that get a heading of their own: with today and tomorrow, a week, day by day. */
const DAY_HEADINGS = 5;

/**
 * Groups unchecked to-dos under their due headings. Overdue holds a past day and today's past times
 * (`isOverdue`); Today, Tomorrow, and each of the five days after hold their own; Later holds anything further out,
 * and No date the undated. Headings with nothing under them are left out. Within a heading the to-dos stand in due
 * order, then in the order they came in.
 *
 * @param items - Unchecked to-dos, in board order.
 * @param now - The household's wall clock now.
 * @returns The headings, in order.
 */
export function dueSections<Item extends DueItem>(
  items: readonly Item[],
  now: Temporal.PlainDateTime,
): DueSection<Item>[] {
  const today = now.toPlainDate();
  const days = Array.from({ length: DAY_HEADINGS + 2 }, (_, at) => today.add({ days: at }));
  const lastDay = days.at(-1) ?? today;
  const buckets = new Map<
    string,
    { kind: SectionKind; date: Temporal.PlainDate | null; items: Item[] }
  >();
  const keys = ["overdue", ...days.map((day) => day.toString()), "later", "none"];
  const bucket = (key: string, kind: SectionKind, date: Temporal.PlainDate | null) => {
    const found = buckets.get(key);
    if (found !== undefined) return found;
    const made = { kind, date, items: [] as Item[] };
    buckets.set(key, made);
    return made;
  };
  for (const item of byDue(items)) {
    if (item.dueDate === null) bucket("none", "none", null).items.push(item);
    else if (isOverdue(item, now)) bucket("overdue", "overdue", null).items.push(item);
    else if (Temporal.PlainDate.compare(item.dueDate, lastDay) > 0) {
      bucket("later", "later", null).items.push(item);
    } else {
      const offset = today.until(item.dueDate, { largestUnit: "days" }).days;
      const kind: SectionKind = offset === 0 ? "today" : offset === 1 ? "tomorrow" : "day";
      bucket(item.dueDate.toString(), kind, item.dueDate).items.push(item);
    }
  }
  return keys.flatMap((key) => {
    const found = buckets.get(key);
    return found === undefined ? [] : [{ key, ...found }];
  });
}

/**
 * The chip a to-do shows under its heading, which already says the day: only the time under Today, Tomorrow, and the
 * day headings; the day and time under Later; the day, coral and led by "Overdue:", once past; nothing for an
 * undated one, or a dated one without a time where the heading says it all.
 *
 * @param item - The to-do.
 * @param kind - Its heading.
 * @param today - Today in the household's zone.
 * @param locale - The household's locale.
 * @param hourCycle - The household's clock.
 * @param words - The near days' words, and the overdue lead ("Overdue: {when}").
 * @returns The chip's words and whether it is overdue, or null for none.
 */
export function sectionChip(
  item: DueItem,
  kind: SectionKind,
  today: Temporal.PlainDate,
  locale: string,
  hourCycle: "h12" | "h24",
  words: NearDays & { readonly overdue: (when: string) => string },
): { readonly text: string; readonly overdue: boolean } | null {
  if (kind === "none" || item.dueDate === null) return null;
  if (kind === "overdue" || kind === "later") {
    const when = dueText(item, today, locale, hourCycle, words);
    if (when === null) return null;
    return kind === "overdue"
      ? { text: words.overdue(when), overdue: true }
      : { text: when, overdue: false };
  }
  if (item.dueTime === null) return null;
  const time = Temporal.PlainTime.from(item.dueTime).toLocaleString(locale, {
    hour: "numeric",
    minute: "2-digit",
    hourCycle: hourCycle === "h24" ? "h23" : "h12",
  });
  return { text: time, overdue: false };
}
