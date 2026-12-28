// birthdays.ts: members' birthdays as yearly all-day occurrences. Nothing is stored: each read expands them from the
// members' profiles, so editing a birthday moves it at once.

// A pure function, unit-tested for Feb 29 and ranges across New Year.

import { Temporal, type MemberColor } from "@app/shared";
import type { Occurrence } from "./types";

/** The name of the household's one birthdays calendar, created at setup. */
export const BIRTHDAYS_CALENDAR_NAME = "Birthdays";

/** What a birthday occurrence needs from a member. */
export interface BirthdayMember {
  readonly id: string;
  readonly name: string;
  readonly color: MemberColor;
  readonly birthday: Temporal.PlainDate | null;
}

/**
 * The birthdays that fall in a range, one all-day occurrence per member per year from the year they were born.
 * A Feb 29 birthday falls on Feb 28 in other years (Temporal's `constrain`; decision record 59). The occurrence
 * carries the member's name as its title and the member's id as its event id: the client words the label, and
 * nothing can be fetched, edited, or deleted behind it.
 *
 * @param members - The active members.
 * @param calendarId - The birthdays calendar, which the occurrences belong to.
 * @param range - The instants asked for; the end is exclusive.
 * @param range.start - The first instant.
 * @param range.end - The instant after the last.
 * @param timeZone - The household zone, which decides when a day starts and ends.
 * @returns The occurrences, in member order and then by year.
 */
export function birthdayOccurrences(
  members: readonly BirthdayMember[],
  calendarId: string,
  range: { readonly start: Temporal.Instant; readonly end: Temporal.Instant },
  timeZone: string,
): Occurrence[] {
  const firstYear = range.start.toZonedDateTimeISO(timeZone).year;
  const lastYear = range.end.toZonedDateTimeISO(timeZone).year;
  const occurrences: Occurrence[] = [];
  for (const member of members) {
    if (member.birthday === null) continue;
    for (let year = Math.max(firstYear, member.birthday.year); year <= lastYear; year += 1) {
      const date = Temporal.PlainDate.from(
        { year, month: member.birthday.month, day: member.birthday.day },
        { overflow: "constrain" },
      );
      const dayStart = date.toZonedDateTime(timeZone).toInstant();
      const dayEnd = date.add({ days: 1 }).toZonedDateTime(timeZone).toInstant();
      if (
        Temporal.Instant.compare(dayStart, range.end) >= 0 ||
        Temporal.Instant.compare(dayEnd, range.start) <= 0
      ) {
        continue;
      }
      occurrences.push({
        eventId: member.id,
        calendarId,
        sourceEventId: member.id,
        originalStart: date.toString(),
        recurring: true,
        title: member.name,
        description: null,
        location: null,
        when: { allDay: true, startDate: date, endDate: date.add({ days: 1 }) },
        memberIds: [member.id],
        color: member.color,
        source: "birthday",
      });
    }
  }
  return occurrences;
}
