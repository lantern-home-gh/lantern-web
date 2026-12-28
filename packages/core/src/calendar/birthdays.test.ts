// birthdays.test.ts: birthdays expand to the right days: yearly from the birth year, Feb 29 on Feb 28 in other
// years, both sides of New Year in a range that crosses it, and nothing for members without one.

import { Temporal } from "@app/shared";
import { describe, expect, it } from "vitest";
import { birthdayOccurrences, type BirthdayMember } from "./birthdays";

const TZ = "Europe/London";

/**
 * A member.
 *
 * @param id - The id and name.
 * @param birthday - The birthday, or none.
 * @returns The member.
 */
function member(id: string, birthday: string | null): BirthdayMember {
  return {
    id,
    name: id,
    color: "sky",
    birthday: birthday === null ? null : Temporal.PlainDate.from(birthday),
  };
}

/**
 * The occurrences' titles and days.
 *
 * @param members - The members.
 * @param start - The range's first instant.
 * @param end - The instant after the last.
 * @returns `title:date` per occurrence.
 */
function days(members: BirthdayMember[], start: string, end: string): string[] {
  return birthdayOccurrences(
    members,
    "cal",
    { start: Temporal.Instant.from(start), end: Temporal.Instant.from(end) },
    TZ,
  ).map((occurrence) =>
    occurrence.when.allDay ? `${occurrence.title}:${occurrence.when.startDate.toString()}` : "?",
  );
}

describe("birthdayOccurrences", () => {
  it("puts a Feb 29 birthday on Feb 28 in other years and on Feb 29 in leap years", () => {
    const leap = member("leap", "2020-02-29");
    expect(days([leap], "2031-02-01T00:00:00Z", "2031-03-01T00:00:00Z")).toEqual([
      "leap:2031-02-28",
    ]);
    expect(days([leap], "2032-02-01T00:00:00Z", "2032-03-01T00:00:00Z")).toEqual([
      "leap:2032-02-29",
    ]);
  });

  it("finds birthdays on both sides of New Year, and none before the birth year", () => {
    const members = [
      member("eve", "1990-12-31"),
      member("day", "2031-01-01"),
      member("none", null),
    ];
    expect(days(members, "2030-12-30T00:00:00Z", "2031-01-02T00:00:00Z")).toEqual([
      "eve:2030-12-31",
      "day:2031-01-01",
    ]);
    // `day` was born in 2031: nothing in 2030.
    expect(days(members, "2029-12-30T00:00:00Z", "2030-01-02T00:00:00Z")).toEqual([
      "eve:2029-12-31",
    ]);
  });

  it("uses the household zone's days: a range ending at midnight London time excludes that day", () => {
    const jo = member("jo", "2000-06-15");
    // Midnight 15 June in London is 23:00Z on the 14th.
    expect(days([jo], "2031-06-01T00:00:00Z", "2031-06-14T23:00:00Z")).toEqual([]);
    expect(days([jo], "2031-06-01T00:00:00Z", "2031-06-14T23:00:01Z")).toEqual(["jo:2031-06-15"]);
  });

  it("describes the occurrence as the member's, read-only, on the birthdays calendar", () => {
    const [occurrence] = birthdayOccurrences(
      [member("jo", "2000-06-15")],
      "cal",
      {
        start: Temporal.Instant.from("2031-06-01T00:00:00Z"),
        end: Temporal.Instant.from("2031-07-01T00:00:00Z"),
      },
      TZ,
    );
    expect(occurrence).toMatchObject({
      eventId: "jo",
      calendarId: "cal",
      memberIds: ["jo"],
      color: "sky",
      source: "birthday",
      recurring: true,
      originalStart: "2031-06-15",
    });
  });
});
