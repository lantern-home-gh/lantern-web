// messages.ts: words and times for what the worker sends people itself, such as reminders, in the household's locale
// and on its clock, from the same messages as the app (apps/web/messages/en.json), as the web's server translator does.

import type { HouseholdIntl } from "@app/core";
import { createTranslator } from "use-intl/core";
import en from "../../web/messages/en.json";

/**
 * A translator for a locale. A locale without its own messages (en-GB, or a language added later) reads English.
 *
 * @param locale - Such as `en-GB`.
 * @returns use-intl's translator over every message.
 */
export function workerTranslator(locale: string) {
  return createTranslator({ locale, messages: en });
}

/**
 * The format for a time of day the worker sends, such as a reminder's "7:30 PM": in the household's zone and on its
 * clock, 12 or 24 hours, since no browser formats it.
 *
 * @param intl - The household's locale, zone, and clock.
 * @returns The hour and minute's format.
 */
export function workerTimeFormat(intl: HouseholdIntl): Intl.DateTimeFormat {
  return new Intl.DateTimeFormat(intl.locale, {
    hour: "numeric",
    minute: "2-digit",
    // Intl's h24 counts hours 1 to 24, so midnight would read 24:15: the household's 24-hour clock is Intl's h23.
    hourCycle: intl.timeFormat === "h24" ? "h23" : "h12",
    timeZone: intl.timeZone,
  });
}
