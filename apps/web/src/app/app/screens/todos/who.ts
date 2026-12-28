// who.ts: who did a to-do (#702): the members a held check offers, and the words a done to-do shows.

import { Temporal, type Member } from "@app/shared";
import { assignable } from "@/components/lists/row-people";

/**
 * The members to offer as who did a to-do: its own people first, then everyone else, each in the household's order,
 * those a to-do can be for only (active, and not the contributor).
 *
 * @param members - The household's members, in order.
 * @param people - Who the to-do is for.
 * @returns The members, in the order to offer them.
 */
export function whoChoices(members: readonly Member[], people: readonly string[]): Member[] {
  const active = assignable(members);
  return [
    ...active.filter((member) => people.includes(member.id)),
    ...active.filter((member) => !people.includes(member.id)),
  ];
}

/**
 * Who checked a done to-do and when, in words: "Sam, 7:15 PM" today, "Sam, Tue 7:15 PM" on another day, on the
 * household's clock; just the time when nobody is named.
 *
 * @param name - Who checked it, or null for nobody.
 * @param checkedAt - When it was checked; null gives nothing.
 * @param context - The household's today and zone, and the locale and clock to word it with.
 * @param context.today - The household's today.
 * @param context.timeZone - The household's zone.
 * @param context.locale - The locale.
 * @param context.hourCycle - The household's clock.
 * @returns The words, or null for a to-do without a checked time.
 */
export function doneByWords(
  name: string | null,
  checkedAt: Temporal.Instant | null,
  context: {
    readonly today: Temporal.PlainDate;
    readonly timeZone: string;
    readonly locale: string;
    readonly hourCycle: "h12" | "h24";
  },
): string | null {
  if (checkedAt === null) return null;
  const when = checkedAt.toZonedDateTimeISO(context.timeZone);
  const sameDay = Temporal.PlainDate.compare(when.toPlainDate(), context.today) === 0;
  const words = new Intl.DateTimeFormat(context.locale, {
    ...(sameDay ? {} : { weekday: "short" }),
    hour: "numeric",
    minute: "2-digit",
    // Intl's h24 counts hours 1 to 24, so midnight would read 24:15: the household's 24-hour clock is Intl's h23.
    hourCycle: context.hourCycle === "h24" ? "h23" : "h12",
    timeZone: context.timeZone,
  }).format(checkedAt.epochMilliseconds);
  return name === null ? words : `${name}, ${words}`;
}
