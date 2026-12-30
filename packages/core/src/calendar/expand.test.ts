// expand.test.ts: the expander's acceptance tests: recurrence with EXDATEs and overrides, DST weekends, all-day and
// midnight-crossing events, COUNT and UNTIL, and members.

// Weekly recurrence with an EXDATE and an override; DST weekends in Europe/London and America/New_York for a 09:00
// event and one in the changed hour (spring gap, autumn overlap); multi-day all-day events; an event crossing midnight;
// a range starting mid-occurrence; COUNT and UNTIL; a rule whose next day never comes; series older than the per-range bound, whose walk skips ahead to
// the range, checked against a walk from DTSTART; effective members (by hand, by keyword rule, by calendar) and
// colour.

import { Temporal, type MemberColor } from "@app/shared";
import { describe, expect, it } from "vitest";
import {
  endInstant,
  expandOccurrences,
  occurrenceAt,
  occurrencesBefore,
  startInstant,
  type ExpandInput,
} from "./expand";
import type { CalendarRecord, EventRecord, InstantRange, Occurrence, When } from "./types";

const CAL = "cal-1";
const ADA = "member-ada";
const BEN = "member-ben";
const calendars = new Map<string, CalendarRecord>([
  [CAL, { id: CAL, name: "Family", color: "slate", visible: true, defaultMemberIds: [ADA] }],
]);
const memberColors = new Map<string, MemberColor>([
  [ADA, "coral"],
  [BEN, "sky"],
]);

/**
 * A timed event.
 *
 * @param id - Its id.
 * @param start - Wall-clock start, ISO without zone.
 * @param end - Wall-clock end.
 * @param tzid - The zone.
 * @param rest - Other fields.
 * @returns The record.
 */
function timed(
  id: string,
  start: string,
  end: string,
  tzid: string,
  rest: Partial<EventRecord> = {},
): EventRecord {
  const when: When = {
    allDay: false,
    start: Temporal.PlainDateTime.from(start).toZonedDateTime(tzid).toInstant(),
    end: Temporal.PlainDateTime.from(end).toZonedDateTime(tzid).toInstant(),
    tzid,
  };
  return {
    id,
    calendarId: CAL,
    uid: `${id}@lantern`,
    recurrenceId: null,
    sequence: 0,
    title: id,
    description: null,
    location: null,
    when,
    rrule: null,
    exdates: [],
    membersManual: false,
    memberIds: [],
    source: "local",
    hidden: false,
    ...rest,
  };
}

/**
 * An all-day event.
 *
 * @param id - Its id.
 * @param startDate - First day.
 * @param endDate - The day after the last.
 * @param rest - Other fields.
 * @returns The record.
 */
function allDay(
  id: string,
  startDate: string,
  endDate: string,
  rest: Partial<EventRecord> = {},
): EventRecord {
  return timed(id, "2026-01-01T00:00", "2026-01-01T01:00", "UTC", {
    when: {
      allDay: true,
      startDate: Temporal.PlainDate.from(startDate),
      endDate: Temporal.PlainDate.from(endDate),
    },
    ...rest,
  });
}

/**
 * A range from two UTC instants.
 *
 * @param start - ISO with Z.
 * @param end - ISO with Z.
 * @returns The range.
 */
function range(start: string, end: string): InstantRange {
  return { start: Temporal.Instant.from(start), end: Temporal.Instant.from(end) };
}

/**
 * Expands with the test calendars and members.
 *
 * @param events - The events.
 * @param window - The range.
 * @param timeZone - The household zone.
 * @returns The occurrences.
 */
function expand(
  events: EventRecord[],
  window: InstantRange,
  timeZone = "Europe/London",
): Occurrence[] {
  const input: ExpandInput = { events, calendars, memberColors, timeZone };
  return expandOccurrences(input, window);
}

/**
 * A timed occurrence's start as wall-clock text in a zone.
 *
 * @param occurrence - The occurrence.
 * @param tzid - The zone.
 * @returns `YYYY-MM-DDTHH:MM` and the offset.
 */
function wall(occurrence: Occurrence, tzid: string): string {
  if (occurrence.when.allDay) return occurrence.when.startDate.toString();
  const zoned = occurrence.when.start.toZonedDateTimeISO(tzid);
  return `${zoned.toPlainDateTime().toString({ smallestUnit: "minute" })}${zoned.offset}`;
}

describe("CAL-8: weekly recurrence with exceptions", () => {
  const master = timed("piano", "2026-09-07T16:00", "2026-09-07T16:30", "Europe/London", {
    rrule: "FREQ=WEEKLY;BYDAY=MO",
    exdates: ["2026-09-21T15:00:00Z"],
  });
  const override = timed("piano-moved", "2026-09-29T17:00", "2026-09-29T17:30", "Europe/London", {
    uid: "piano@lantern",
    recurrenceId: "2026-09-28T15:00:00Z",
    title: "Piano (moved)",
  });

  it("skips the EXDATE, replaces the overridden instance, and keys each by its original start", () => {
    const found = expand([master, override], range("2026-09-01T00:00:00Z", "2026-10-06T00:00:00Z"));

    expect(
      found.map((o) => [wall(o, "Europe/London"), o.originalStart, o.title, o.eventId]),
    ).toEqual([
      ["2026-09-07T16:00+01:00", "2026-09-07T15:00:00Z", "piano", "piano"],
      ["2026-09-14T16:00+01:00", "2026-09-14T15:00:00Z", "piano", "piano"],
      ["2026-09-29T17:00+01:00", "2026-09-28T15:00:00Z", "Piano (moved)", "piano"],
      ["2026-10-05T16:00+01:00", "2026-10-05T15:00:00Z", "piano", "piano"],
    ]);
    expect(found[2]?.sourceEventId).toBe("piano-moved");
  });
});

describe("CAL-8: DST", () => {
  // Europe/London: clocks go forward 2026-03-29 at 01:00 GMT (01:30 doesn't exist) and back 2026-10-25 at 02:00 BST
  // (01:30 happens twice). America/New_York: forward 2026-03-08 at 02:00, back 2026-11-01 at 02:00.
  it("keeps a 09:00 weekly event at 09:00 across both changes in Europe/London", () => {
    const event = timed("school", "2026-03-23T09:00", "2026-03-23T10:00", "Europe/London", {
      rrule: "FREQ=WEEKLY",
    });

    const spring = expand([event], range("2026-03-22T00:00:00Z", "2026-04-07T00:00:00Z"));
    const autumn = expand([event], range("2026-10-18T00:00:00Z", "2026-11-03T00:00:00Z"));

    expect(spring.map((o) => wall(o, "Europe/London"))).toEqual([
      "2026-03-23T09:00+00:00",
      "2026-03-30T09:00+01:00",
      "2026-04-06T09:00+01:00",
    ]);
    expect(autumn.map((o) => wall(o, "Europe/London"))).toEqual([
      "2026-10-19T09:00+01:00",
      "2026-10-26T09:00+00:00",
      "2026-11-02T09:00+00:00",
    ]);
    // An hour long every time, even in the weeks the offset changed.
    for (const o of [...spring, ...autumn]) {
      expect(o.when.allDay ? null : o.when.start.until(o.when.end).total("minutes")).toBe(60);
    }
  });

  it("moves a 01:30 daily event forward through the spring gap and takes the first 01:30 in autumn", () => {
    const event = timed("backup", "2026-03-28T01:30", "2026-03-28T02:00", "Europe/London", {
      rrule: "FREQ=DAILY",
    });

    const spring = expand([event], range("2026-03-28T00:00:00Z", "2026-03-31T00:00:00Z"));
    const autumn = expand([event], range("2026-10-24T00:00:00Z", "2026-10-27T00:00:00Z"));

    // 01:30 GMT on the 28th; 02:30 BST (01:30 UTC) on the 29th, when 01:30 is skipped; 01:30 BST on the 30th.
    expect(
      spring.map((o) => [wall(o, "Europe/London"), o.when.allDay ? "" : o.when.start.toString()]),
    ).toEqual([
      ["2026-03-28T01:30+00:00", "2026-03-28T01:30:00Z"],
      ["2026-03-29T02:30+01:00", "2026-03-29T01:30:00Z"],
      ["2026-03-30T01:30+01:00", "2026-03-30T00:30:00Z"],
    ]);
    // On the 25th, 01:30 BST comes first (00:30 UTC); the second 01:30, GMT, is not a separate occurrence.
    expect(
      autumn.map((o) => [wall(o, "Europe/London"), o.when.allDay ? "" : o.when.start.toString()]),
    ).toEqual([
      ["2026-10-24T01:30+01:00", "2026-10-24T00:30:00Z"],
      ["2026-10-25T01:30+01:00", "2026-10-25T00:30:00Z"],
      ["2026-10-26T01:30+00:00", "2026-10-26T01:30:00Z"],
    ]);
  });

  it("does the same in America/New_York", () => {
    const nine = timed("soccer", "2026-03-01T09:00", "2026-03-01T10:30", "America/New_York", {
      rrule: "FREQ=WEEKLY",
    });
    // New York's gap is 02:00 to 03:00, so the skipped time is 02:30; the repeated hour in autumn is 01:00 to 02:00.
    const gap = timed("gap", "2026-03-07T02:30", "2026-03-07T03:00", "America/New_York", {
      rrule: "FREQ=DAILY",
    });
    const late = timed("late", "2026-10-31T01:30", "2026-10-31T02:00", "America/New_York", {
      rrule: "FREQ=DAILY",
    });

    const weekly = expand(
      [nine],
      range("2026-03-01T00:00:00Z", "2026-03-16T00:00:00Z"),
      "America/New_York",
    );
    const spring = expand(
      [gap],
      range("2026-03-07T00:00:00Z", "2026-03-10T00:00:00Z"),
      "America/New_York",
    );
    const autumn = expand(
      [late],
      range("2026-10-31T00:00:00Z", "2026-11-03T00:00:00Z"),
      "America/New_York",
    );

    expect(weekly.map((o) => wall(o, "America/New_York"))).toEqual([
      "2026-03-01T09:00-05:00",
      "2026-03-08T09:00-04:00",
      "2026-03-15T09:00-04:00",
    ]);
    expect(spring.map((o) => wall(o, "America/New_York"))).toEqual([
      "2026-03-07T02:30-05:00",
      "2026-03-08T03:30-04:00",
      "2026-03-09T02:30-04:00",
    ]);
    expect(autumn.map((o) => wall(o, "America/New_York"))).toEqual([
      "2026-10-31T01:30-04:00",
      "2026-11-01T01:30-04:00",
      "2026-11-02T01:30-05:00",
    ]);
  });
});

describe("CAL-8: all-day and midnight", () => {
  it("expands a multi-day all-day event once, and includes it on every day it spans", () => {
    const trip = allDay("trip", "2026-07-10", "2026-07-13");

    const whole = expand([trip], range("2026-07-01T00:00:00Z", "2026-08-01T00:00:00Z"));
    const middle = expand([trip], range("2026-07-11T12:00:00Z", "2026-07-11T13:00:00Z"));
    const after = expand([trip], range("2026-07-12T23:00:00Z", "2026-07-14T00:00:00Z"));

    expect(whole.map((o) => [o.when.allDay, o.originalStart])).toEqual([[true, "2026-07-10"]]);
    expect(middle).toHaveLength(1);
    // The 13th is the exclusive end: in Europe/London the event ends at 2026-07-12T23:00Z.
    expect(after).toHaveLength(0);
  });

  it("repeats an all-day event by date, with UNTIL as a date", () => {
    const bins = allDay("bins", "2026-01-05", "2026-01-06", {
      rrule: "FREQ=WEEKLY;UNTIL=20260126",
    });

    const found = expand([bins], range("2025-12-01T00:00:00Z", "2026-03-01T00:00:00Z"));

    expect(found.map((o) => o.originalStart)).toEqual([
      "2026-01-05",
      "2026-01-12",
      "2026-01-19",
      "2026-01-26",
    ]);
  });

  it("keeps an event that crosses midnight whole, and finds it from either day", () => {
    const party = timed("party", "2026-12-31T21:00", "2027-01-01T02:00", "Europe/London");

    const eve = expand([party], range("2026-12-31T00:00:00Z", "2027-01-01T00:00:00Z"));
    const day = expand([party], range("2027-01-01T00:00:00Z", "2027-01-02T00:00:00Z"));

    expect(eve).toHaveLength(1);
    expect(day).toHaveLength(1);
    const when = eve[0]?.when;
    expect(when !== undefined && !when.allDay ? when.end.toString() : null).toBe(
      "2027-01-01T02:00:00Z",
    );
  });

  it("includes an occurrence already under way when the range starts, and stops at the range end", () => {
    const standup = timed("standup", "2026-05-04T09:00", "2026-05-04T10:00", "UTC", {
      rrule: "FREQ=DAILY",
    });

    const found = expand([standup], range("2026-05-05T09:30:00Z", "2026-05-07T09:00:00Z"), "UTC");

    expect(found.map((o) => o.originalStart)).toEqual([
      "2026-05-05T09:00:00Z",
      "2026-05-06T09:00:00Z",
    ]);
  });
});

describe("CAL-8: COUNT and UNTIL", () => {
  it("stops after COUNT occurrences, counting EXDATEs", () => {
    const event = timed("course", "2026-02-02T18:00", "2026-02-02T19:00", "Europe/London", {
      rrule: "FREQ=WEEKLY;COUNT=4",
      exdates: ["2026-02-09T18:00:00Z"],
    });

    const found = expand([event], range("2026-01-01T00:00:00Z", "2026-06-01T00:00:00Z"));

    expect(found.map((o) => o.originalStart)).toEqual([
      "2026-02-02T18:00:00Z",
      "2026-02-16T18:00:00Z",
      "2026-02-23T18:00:00Z",
    ]);
  });

  it("stops at UNTIL, given as a UTC instant, inclusive", () => {
    const event = timed("course", "2026-02-02T18:00", "2026-02-02T19:00", "Europe/London", {
      rrule: "FREQ=WEEKLY;UNTIL=20260216T180000Z",
    });

    const found = expand([event], range("2026-01-01T00:00:00Z", "2026-06-01T00:00:00Z"));

    expect(found.map((o) => o.originalStart)).toEqual([
      "2026-02-02T18:00:00Z",
      "2026-02-09T18:00:00Z",
      "2026-02-16T18:00:00Z",
    ]);
  });
});

describe("CAL-8: a series whose next day never comes", () => {
  // Issue #2112: ical.js looked for 30 February for ever inside one step, so one such event from a subscribed calendar
  // stopped the server for the whole household on every calendar read.
  it("shows its first day and nothing after, and leaves the other events showing", () => {
    const never = allDay("never", "2026-12-01", "2026-12-02", {
      rrule: "FREQ=DAILY;BYMONTH=2;BYMONTHDAY=30",
    });
    const piano = timed("piano", "2026-12-07T15:00", "2026-12-07T15:30", "Europe/London", {
      rrule: "FREQ=WEEKLY",
    });

    const first = expand([never, piano], range("2026-11-30T00:00:00Z", "2026-12-07T00:00:00Z"));
    const later = expand([never, piano], range("2026-12-28T00:00:00Z", "2027-01-04T00:00:00Z"));

    expect(first.map((o) => o.originalStart)).toEqual(["2026-12-01"]);
    expect(later.map((o) => o.originalStart)).toEqual(["2026-12-28T15:00:00Z"]);
  });

  it("shows nothing of a series whose first day is never found", () => {
    const never = timed("never", "2023-02-06T09:00", "2023-02-06T10:00", "Europe/London", {
      rrule: "FREQ=MONTHLY;INTERVAL=48;BYDAY=5MO",
    });

    expect(expand([never], range("2023-02-01T00:00:00Z", "2027-03-01T00:00:00Z"))).toEqual([]);
  });
});

describe("CAL-8: series older than the per-range bound", () => {
  // Issue #1336: the walk started at DTSTART and counted every occurrence it passed against the 2,000 bound, so a
  // daily series more than about 5.5 years old yielded nothing for today and vanished.
  it("yields this week's occurrences of a daily series started ten years ago, at 09:00 across the DST change", () => {
    const vitamins = timed("vitamins", "2016-10-24T09:00", "2016-10-24T09:05", "Europe/London", {
      rrule: "FREQ=DAILY",
    });

    const found = expand([vitamins], range("2026-10-19T00:00:00Z", "2026-10-26T00:00:00Z"));

    expect(found.map((o) => [wall(o, "Europe/London"), o.originalStart])).toEqual([
      ["2026-10-19T09:00+01:00", "2026-10-19T08:00:00Z"],
      ["2026-10-20T09:00+01:00", "2026-10-20T08:00:00Z"],
      ["2026-10-21T09:00+01:00", "2026-10-21T08:00:00Z"],
      ["2026-10-22T09:00+01:00", "2026-10-22T08:00:00Z"],
      ["2026-10-23T09:00+01:00", "2026-10-23T08:00:00Z"],
      ["2026-10-24T09:00+01:00", "2026-10-24T08:00:00Z"],
      ["2026-10-25T09:00+00:00", "2026-10-25T09:00:00Z"],
    ]);
  });

  it("yields this week's days of an all-day daily series started ten years ago", () => {
    const reading = allDay("reading", "2016-10-24", "2016-10-25", { rrule: "FREQ=DAILY" });

    const found = expand([reading], range("2026-10-19T00:00:00Z", "2026-10-22T00:00:00Z"), "UTC");

    expect(found.map((o) => o.originalStart)).toEqual(["2026-10-19", "2026-10-20", "2026-10-21"]);
  });

  it("still ends a COUNT-bounded series at its COUNT, walked from DTSTART past the old bound", () => {
    // The 3,000th occurrence of a daily series from 2018-01-01 is 2026-03-19.
    const course = timed("course", "2018-01-01T09:00", "2018-01-01T10:00", "UTC", {
      rrule: "FREQ=DAILY;COUNT=3000",
    });

    const found = expand([course], range("2026-03-16T00:00:00Z", "2026-03-23T00:00:00Z"), "UTC");

    expect(found.map((o) => o.originalStart)).toEqual([
      "2026-03-16T09:00:00Z",
      "2026-03-17T09:00:00Z",
      "2026-03-18T09:00:00Z",
      "2026-03-19T09:00:00Z",
    ]);
  });

  // Each rule's occurrences in a window, found with the skip ahead, must equal those found by walking from DTSTART
  // (a range starting before DTSTART never skips). Each series starts about two years before the window, with the
  // first occurrence chosen to sit badly with the rule where that's possible (a DTSTART the rule's BYDAY wouldn't give).
  const window = range("2026-03-01T00:00:00Z", "2026-04-05T00:00:00Z");
  const series: [string, EventRecord][] = [
    [
      "fortnightly on three days with a Sunday week start, in New York",
      timed("a", "2024-03-06T18:30", "2024-03-06T19:30", "America/New_York", {
        rrule: "FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE,FR;WKST=SU",
      }),
    ],
    [
      "weekly on Mondays from a Wednesday",
      timed("b", "2024-03-06T09:00", "2024-03-06T10:00", "Europe/London", {
        rrule: "FREQ=WEEKLY;BYDAY=MO",
      }),
    ],
    [
      "every third day",
      timed("c", "2024-03-06T07:15", "2024-03-06T07:45", "Europe/London", {
        rrule: "FREQ=DAILY;INTERVAL=3",
      }),
    ],
    [
      "daily on Mondays and Tuesdays from a Thursday",
      timed("d", "2024-03-07T01:30", "2024-03-07T02:00", "Europe/London", {
        rrule: "FREQ=DAILY;BYDAY=MO,TU",
      }),
    ],
    [
      "daily at four times",
      timed("e", "2025-06-04T13:00", "2025-06-04T13:10", "America/New_York", {
        rrule: "FREQ=DAILY;BYHOUR=9,17;BYMINUTE=0,30",
      }),
    ],
    [
      "hourly at two hours, from neither",
      timed("f", "2025-06-01T13:00", "2025-06-01T13:30", "Europe/London", {
        rrule: "FREQ=HOURLY;BYHOUR=9,17",
      }),
    ],
    [
      "every five hours",
      timed("g", "2025-06-01T02:00", "2025-06-01T03:00", "Europe/London", {
        rrule: "FREQ=HOURLY;INTERVAL=5",
      }),
    ],
    [
      "weekly until a day in the window",
      timed("h", "2024-03-06T09:00", "2024-03-06T10:00", "Europe/London", {
        rrule: "FREQ=WEEKLY;UNTIL=20260318T090000Z",
      }),
    ],
    [
      "a two-day all-day event every third week",
      allDay("i", "2024-03-02", "2024-03-04", { rrule: "FREQ=WEEKLY;INTERVAL=3" }),
    ],
    [
      "an all-day event every other day",
      allDay("j", "2024-03-02", "2024-03-03", { rrule: "FREQ=DAILY;INTERVAL=2" }),
    ],
  ];

  it.each(series)("skips ahead to the same occurrences as a walk from DTSTART: %s", (_, event) => {
    const fromStart = expand([event], range("2024-01-01T00:00:00Z", "2026-04-05T00:00:00Z")).filter(
      (o) =>
        Temporal.Instant.compare(startInstant(o.when, "Europe/London"), window.end) < 0 &&
        Temporal.Instant.compare(endInstant(o.when, "Europe/London"), window.start) > 0,
    );

    const skipped = expand([event], window);

    expect(fromStart.length).toBeGreaterThan(0);
    expect(skipped.map((o) => o.originalStart)).toEqual(fromStart.map((o) => o.originalStart));
  });

  it("finds an occurrence of a ten-year-old series for the edit scopes, and counts what came before it from DTSTART", () => {
    const vitamins = timed("vitamins", "2016-01-01T09:00", "2016-01-01T09:05", "UTC", {
      rrule: "FREQ=DAILY",
    });

    const when = occurrenceAt(vitamins, "2026-01-01T09:00:00Z");

    expect(when !== null && !when.allDay ? when.start.toString() : null).toBe(
      "2026-01-01T09:00:00Z",
    );
    expect(occurrenceAt(vitamins, "2026-01-01T09:30:00Z")).toBeNull();
    // 2016-01-01 to 2026-01-01 is 3,653 days, past the old bound of 2,000.
    expect(occurrencesBefore(vitamins, "2026-01-01T09:00:00Z")).toBe(3653);
  });
});

describe("CAL-2: effective members and colour", () => {
  it("uses the calendar's defaults until members are assigned by hand, and the first member's colour", () => {
    const byDefault = timed("a", "2026-06-01T10:00", "2026-06-01T11:00", "UTC");
    const manual = timed("b", "2026-06-01T12:00", "2026-06-01T13:00", "UTC", {
      membersManual: true,
      memberIds: [BEN, "member-gone", ADA],
    });
    const nobody = timed("c", "2026-06-01T14:00", "2026-06-01T15:00", "UTC", {
      membersManual: true,
      memberIds: [],
    });

    const found = expand(
      [nobody, manual, byDefault],
      range("2026-06-01T00:00:00Z", "2026-06-02T00:00:00Z"),
      "UTC",
    );

    expect(found.map((o) => [o.eventId, o.memberIds, o.color])).toEqual([
      ["a", [ADA], "coral"],
      ["b", [BEN, ADA], "sky"],
      ["c", [], "slate"],
    ]);
  });

  it("puts keyword rules between members chosen by hand and the calendar's defaults", () => {
    const soccer = timed("s", "2026-06-01T10:00", "2026-06-01T11:00", "UTC", { title: "Soccer" });
    const chosen = timed("m", "2026-06-01T12:00", "2026-06-01T13:00", "UTC", {
      title: "Soccer final",
      membersManual: true,
      memberIds: [ADA],
    });
    const other = timed("o", "2026-06-01T14:00", "2026-06-01T15:00", "UTC", { title: "Dentist" });
    const ruleMembers = (title: string) => (title.includes("Soccer") ? [BEN] : null);

    const found = expandOccurrences(
      { events: [soccer, chosen, other], calendars, memberColors, timeZone: "UTC", ruleMembers },
      range("2026-06-01T00:00:00Z", "2026-06-02T00:00:00Z"),
    );

    expect(found.map((o) => [o.eventId, o.memberIds])).toEqual([
      ["s", [BEN]],
      ["m", [ADA]],
      ["o", [ADA]],
    ]);
  });

  it("skips events of an unknown calendar", () => {
    const stray = timed("x", "2026-06-01T10:00", "2026-06-01T11:00", "UTC", {
      calendarId: "other",
    });
    expect(expand([stray], range("2026-06-01T00:00:00Z", "2026-06-02T00:00:00Z"), "UTC")).toEqual(
      [],
    );
  });
});
