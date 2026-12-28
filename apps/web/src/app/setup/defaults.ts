// defaults.ts: what the setup wizard pre-fills from the browser: time zone, locale, week start, clock, and units. Every
// value stays editable; these only save typing for the common case.

import { Temporal, isLocale, isTimeZone } from "@app/shared";

/** The pre-filled household settings. */
export interface HouseholdDefaults {
  readonly timezone: string;
  readonly locale: string;
  readonly timeFormat: "h12" | "h24";
  /** 0 = Sunday … 6 = Saturday. */
  readonly weekStart: number;
  readonly units: "metric" | "imperial";
}

/** What the detection reads; `window.navigator` in the browser, a stand-in in tests. */
export interface BrowserHints {
  readonly language?: string | undefined;
  readonly timeZone?: string | undefined;
}

/** Countries that measure in Fahrenheit and miles. */
const IMPERIAL_REGIONS = new Set(["US", "LR", "MM"]);

/**
 * Detects the defaults.
 *
 * @param hints - The browser's language and time zone; the time zone defaults to `Intl`'s resolved one.
 * @returns Defaults the wizard can show; anything the browser doesn't say falls back to UTC, English, Sunday, 12-hour,
 *   metric.
 */
export function detectHouseholdDefaults(hints: BrowserHints = {}): HouseholdDefaults {
  const timeZone = hints.timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
  const timezone = isTimeZone(timeZone) ? timeZone : "UTC";
  const language = hints.language ?? "en";
  const locale = isLocale(language) ? language : "en";
  const info = new Intl.Locale(locale);
  const { region } = info.maximize();
  return {
    timezone,
    locale,
    timeFormat: usesTwelveHourClock(locale) ? "h12" : "h24",
    weekStart: firstDayOfWeek(info),
    units: region !== undefined && IMPERIAL_REGIONS.has(region) ? "imperial" : "metric",
  };
}

/**
 * Whether a locale writes 3 pm rather than 15:00.
 *
 * @param locale - A BCP 47 tag.
 * @returns What `Intl` resolves `hour12` to for it.
 */
function usesTwelveHourClock(locale: string): boolean {
  return new Intl.DateTimeFormat(locale, { hour: "numeric" }).resolvedOptions().hour12 === true;
}

/**
 * The locale's first day of the week, as the household stores it.
 *
 * @param locale - The locale.
 * @returns 1 for Monday, 6 for Saturday, or 0 for Sunday. `Intl.Locale`'s week info counts Monday as 1 and Sunday
 *   as 7; when the browser lacks it, or names another day, Sunday.
 */
function firstDayOfWeek(locale: Intl.Locale): number {
  const withWeekInfo = locale as Intl.Locale & {
    getWeekInfo?: () => { firstDay: number };
    weekInfo?: { firstDay: number };
  };
  const firstDay = withWeekInfo.getWeekInfo?.().firstDay ?? withWeekInfo.weekInfo?.firstDay;
  const day = firstDay === undefined ? 0 : firstDay % 7;
  // Only Monday, Saturday, and Sunday are offered, here and in Settings → Household, which shows any other day as
  // Sunday. A week that starts on another day, as on Friday in the Maldives, starts on Sunday too, so the form, its
  // review, and Settings agree.
  return day === 1 || day === 6 ? day : 0;
}

/**
 * Every time zone this browser knows, with the detected one included even if it's an alias the list lacks.
 *
 * @param current - The zone to make sure is listed.
 * @returns Sorted IANA names.
 */
export function timeZoneOptions(current: string): string[] {
  const zones = new Set(Intl.supportedValuesOf("timeZone"));
  zones.add("UTC");
  zones.add(current);
  return [...zones].sort();
}

/**
 * Today's date in a zone, for the birthday field's upper bound.
 *
 * @param timeZone - The zone.
 * @returns `YYYY-MM-DD`.
 */
export function todayIn(timeZone: string): string {
  return Temporal.Now.plainDateISO(timeZone).toString();
}
