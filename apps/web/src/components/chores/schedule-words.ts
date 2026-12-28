// schedule-words.ts: a chore's schedule in plain words ("Every other Tuesday", "On the last day of every month"), made
// of the `chores.schedule` messages, with weekday names and lists from the locale.

import { Temporal, type ScheduleForm } from "@app/shared";

/** The `chores.schedule` messages the words are made of. */
export type ScheduleMessage =
  | "once"
  | "daily"
  | "weekdays"
  | "weekly"
  | "monthlyDay"
  | "monthlyLastDay"
  | "monthlyWeekday"
  | "ordinal"
  | "nth.1"
  | "nth.2"
  | "nth.3"
  | "nth.4"
  | "nth.last";

/** A translator for those messages: next-intl's, for `chores.schedule`. */
export type ScheduleTranslator = (
  key: ScheduleMessage,
  values?: Record<string, string | number>,
) => string;

/**
 * The message naming a weekday's place in its month.
 *
 * @param nth - 1 to 4, or -1 for the last.
 * @returns The message's key: "first" to "fourth", or "last".
 */
export function nthMessage(nth: number): ScheduleMessage {
  return (["nth.1", "nth.2", "nth.3", "nth.4"] as const)[nth - 1] ?? "nth.last";
}

/**
 * A weekday's name.
 *
 * @param day - Temporal's weekday: Monday is 1.
 * @param locale - The locale.
 * @param width - "long" (Tuesday) or "short" (Tue).
 * @returns The name.
 */
export function weekdayName(day: number, locale: string, width: "long" | "short" = "long"): string {
  // 2024-01-01 was a Monday.
  const date = Temporal.PlainDate.from("2024-01-01").add({ days: day - 1 });
  return new Intl.DateTimeFormat(locale, { weekday: width, timeZone: "UTC" }).format(
    date.toZonedDateTime("UTC").epochMilliseconds,
  );
}

/**
 * The schedule in words.
 *
 * @param form - The schedule.
 * @param startsOn - The chore's first day, which a chore done once falls on.
 * @param locale - For weekday names, lists of them, and the date.
 * @param t - The `chores.schedule` messages.
 * @returns The words.
 */
export function scheduleWords(
  form: ScheduleForm,
  startsOn: Temporal.PlainDate,
  locale: string,
  t: ScheduleTranslator,
): string {
  switch (form.kind) {
    case "once":
      return t("once", {
        date: new Intl.DateTimeFormat(locale, {
          weekday: "long",
          month: "long",
          day: "numeric",
          timeZone: "UTC",
        }).format(startsOn.toZonedDateTime("UTC").epochMilliseconds),
      });
    case "daily":
      return t("daily", { every: form.every });
    case "weekdays":
      return t("weekdays");
    case "weekly":
      return t("weekly", {
        every: form.every,
        days: new Intl.ListFormat(locale).format(form.days.map((day) => weekdayName(day, locale))),
      });
    case "monthly_day":
      return form.day === -1
        ? t("monthlyLastDay", { every: form.every })
        : t("monthlyDay", { every: form.every, day: t("ordinal", { day: form.day }) });
    case "monthly_weekday":
      return t("monthlyWeekday", {
        every: form.every,
        nth: t(nthMessage(form.nth)),
        weekday: weekdayName(form.weekday, locale),
      });
  }
}
