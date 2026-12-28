// holidays.ts: holiday calendars: a country's holidays, or a region's, as all-day occurrences computed offline by
// date-holidays whenever events are read, so nothing is stored or synced.

// The countries and regions it knows, for Settings' picker. SPEC Section 4 names the library; its data is CC BY 3.0
// (docs/integrations/date-holidays.md).

import { Temporal, type HolidayPlace, type MemberColor } from "@app/shared";
import type HolidaysClass from "date-holidays";
import { sha256Hex } from "../crypto";
import type { Db } from "../db";
import { ValidationFailedError } from "../errors";
import { getHouseholdIntl } from "../household/household";
import { authorize } from "../permissions";
import type { Principal } from "../principal";
import type { Occurrence } from "./types";

type Holidays = typeof HolidaysClass;

let loaded: Promise<Holidays> | null = null;

/**
 * date-holidays, loaded on first use: its rules for 200 countries are megabytes of code that a household without a
 * holiday calendar never needs in memory (docs/perf.md).
 *
 * @returns The library's class.
 */
function library(): Promise<Holidays> {
  loaded ??= import("date-holidays").then((module) => module.default);
  return loaded;
}

/** The kinds of day a holiday calendar shows: public and bank holidays always, observances when asked for. */
export const HOLIDAY_TYPES = ["public", "bank"] as const;
export const OBSERVANCE_TYPE = "observance";

/** Every kind of day date-holidays knows; a stored type outside these is ignored. */
const KNOWN_TYPES = ["public", "bank", "optional", "school", "observance"] as const;

type HolidayType = (typeof KNOWN_TYPES)[number];

/** A holiday calendar, as expansion needs it. */
export interface HolidayCalendar {
  readonly id: string;
  readonly country: string;
  readonly region: string | null;
  readonly types: readonly string[];
  readonly color: MemberColor;
  readonly defaultMemberIds: readonly string[];
}

/**
 * The holidays of each calendar that overlap a range, one all-day occurrence each (or several days, for the few
 * holidays that last longer). A holiday's date is the one its own country keeps, whatever the household's zone; the
 * household's zone only decides which days the range covers, as for every all-day event. Names are in the
 * household's language where date-holidays has it, and in the country's own otherwise.
 *
 * @param calendars - The visible holiday calendars.
 * @param range - The instants asked for; the end is exclusive.
 * @param range.start - The first instant.
 * @param range.end - The instant after the last.
 * @param intl - The household's zone and locale.
 * @param intl.timeZone - The zone.
 * @param intl.locale - The locale, whose language names the holidays.
 * @param memberColors - The active members' colours: a calendar's usual members colour its holidays.
 * @returns The occurrences, by calendar and then by date.
 */
export async function holidayOccurrences(
  calendars: readonly HolidayCalendar[],
  range: { readonly start: Temporal.Instant; readonly end: Temporal.Instant },
  intl: { readonly timeZone: string; readonly locale: string },
  memberColors: ReadonlyMap<string, MemberColor>,
): Promise<Occurrence[]> {
  if (calendars.length === 0) return [];
  const Holidays = await library();
  const { language } = new Intl.Locale(intl.locale);
  const firstYear = range.start.toZonedDateTimeISO(intl.timeZone).year;
  const lastYear = range.end.toZonedDateTimeISO(intl.timeZone).year;
  const occurrences: Occurrence[] = [];
  for (const calendar of calendars) {
    const types = calendar.types.filter((type): type is HolidayType =>
      (KNOWN_TYPES as readonly string[]).includes(type),
    );
    const options = { languages: [language], types };
    const holidays =
      calendar.region === null
        ? new Holidays(calendar.country, options)
        : new Holidays(calendar.country, calendar.region, options);
    const memberIds = calendar.defaultMemberIds.filter((id) => memberColors.has(id));
    const [first] = memberIds;
    for (let year = firstYear; year <= lastYear; year += 1) {
      for (const holiday of holidays.getHolidays(year)) {
        // `date` is the local date and time it starts in its own country ("2032-12-24 14:00:00" for a half day).
        const startDate = Temporal.PlainDate.from(holiday.date.slice(0, 10));
        const hours = Temporal.Instant.fromEpochMilliseconds(holiday.start.getTime())
          .until(Temporal.Instant.fromEpochMilliseconds(holiday.end.getTime()))
          .total("hours");
        const endDate = startDate.add({ days: Math.max(1, Math.round(hours / 24)) });
        const dayStart = startDate.toZonedDateTime(intl.timeZone).toInstant();
        const dayEnd = endDate.toZonedDateTime(intl.timeZone).toInstant();
        if (
          Temporal.Instant.compare(dayStart, range.end) >= 0 ||
          Temporal.Instant.compare(dayEnd, range.start) <= 0
        ) {
          continue;
        }
        const id = holidayId(calendar.id, startDate, holiday.name);
        occurrences.push({
          eventId: id,
          calendarId: calendar.id,
          sourceEventId: id,
          originalStart: startDate.toString(),
          recurring: false,
          title: holiday.name,
          description: null,
          location: null,
          when: { allDay: true, startDate, endDate },
          memberIds,
          color: first === undefined ? calendar.color : (memberColors.get(first) ?? calendar.color),
          source: "holiday",
        });
      }
    }
  }
  return occurrences;
}

/**
 * The countries date-holidays knows, named in the household's language and sorted by name, for the picker.
 *
 * @param db - The database client.
 * @param principal - Anyone in the household.
 * @returns The countries.
 * @throws ForbiddenError for a principal that can't read the household.
 */
export async function listHolidayCountries(db: Db, principal: Principal): Promise<HolidayPlace[]> {
  authorize(principal, "records.read");
  const { locale } = await getHouseholdIntl(db);
  const Holidays = await library();
  return sortedPlaces(new Holidays().getCountries(new Intl.Locale(locale).language), locale);
}

/**
 * A country's regions (states, provinces, nations), named in the household's language and sorted, for the picker;
 * empty for a country without any.
 *
 * @param db - The database client.
 * @param principal - Anyone in the household.
 * @param country - The ISO 3166 country code.
 * @returns The regions.
 * @throws ForbiddenError; ValidationFailedError `unknown_country`.
 */
export async function listHolidayRegions(
  db: Db,
  principal: Principal,
  country: string,
): Promise<HolidayPlace[]> {
  authorize(principal, "records.read");
  const { locale } = await getHouseholdIntl(db);
  const Holidays = await library();
  const { language } = new Intl.Locale(locale);
  if (!(country in new Holidays().getCountries(language))) throw unknownCountry();
  return sortedPlaces(statesOf(new Holidays(), country, language), locale);
}

/**
 * Checks a place before a calendar is made for it: date-holidays itself falls back to the whole country for a region
 * it doesn't know, which would show the wrong holidays without a word.
 *
 * @param country - The country code.
 * @param region - The region code, or `null`.
 * @throws ValidationFailedError `unknown_country` or `unknown_region`.
 */
export async function assertHolidayPlace(country: string, region: string | null): Promise<void> {
  const Holidays = await library();
  if (!(country in new Holidays().getCountries())) throw unknownCountry();
  if (region !== null && !(region in statesOf(new Holidays(), country))) {
    throw new ValidationFailedError("There are no holidays for that region.", "unknown_region");
  }
}

/**
 * A stable id for a holiday occurrence, shaped as a UUID (version 8, made from a hash) because occurrences carry
 * UUIDs: the same holiday on the same calendar gets the same id on every read, so the client keeps its place.
 *
 * @param calendarId - The calendar.
 * @param date - The holiday's date.
 * @param name - The holiday's name.
 * @returns The id.
 */
export function holidayId(calendarId: string, date: Temporal.PlainDate, name: string): string {
  const hex = sha256Hex(`${calendarId}\u0000${date.toString()}\u0000${name}`);
  const variant = ((parseInt(hex.charAt(16), 16) & 0x3) | 0x8).toString(16);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-8${hex.slice(13, 16)}-${variant}${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

/**
 * A country's regions by code.
 *
 * NOTE: date-holidays' types say `getStates` always returns an object, but it returns `undefined` for a country
 * without regions (Monaco), so the result is widened and defaulted here.
 *
 * @param holidays - A date-holidays instance.
 * @param country - The country code.
 * @param language - The language for the names, or the country's own.
 * @returns The regions' names by code; empty when there are none.
 */
function statesOf(
  holidays: InstanceType<Holidays>,
  country: string,
  language?: string,
): Readonly<Record<string, string>> {
  const states = holidays.getStates(country, language) as Record<string, string> | undefined;
  return states ?? {};
}

function sortedPlaces(byCode: Readonly<Record<string, string>>, locale: string): HolidayPlace[] {
  const collator = new Intl.Collator(locale);
  return Object.entries(byCode)
    .map(([code, name]) => ({ code, name }))
    .sort((a, b) => collator.compare(a.name, b.name));
}

function unknownCountry(): ValidationFailedError {
  return new ValidationFailedError("There are no holidays for that country.", "unknown_country");
}
