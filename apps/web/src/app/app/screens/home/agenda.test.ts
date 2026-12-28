// agenda.test.ts: Home's agenda card: the range it reads, which occurrences it leaves to other cards or a display
// hides, and the week ahead's days in the household's zone.

import { Temporal, type Occurrence } from "@app/shared";
import { describe, expect, it } from "vitest";
import { AHEAD_DAYS, agendaOccurrences, agendaRange, aheadDays } from "./agenda";

const ZONE = "America/New_York";
const TODAY = Temporal.PlainDate.from("2031-03-12");
const JO = "0190f3a0-0000-7000-8000-00000000000a";
const SAM = "0190f3a0-0000-7000-8000-00000000000b";

/**
 * An occurrence, timed in the household's zone or all day.
 *
 * @param title - Its title, which the tests read back.
 * @param when - An all-day span, or a start and end in the household's zone.
 * @param extra - Anything else, such as its members or source.
 * @returns The occurrence.
 */
function occurrence(
  title: string,
  when: { allDay: true; startDate: string; endDate: string } | { start: string; end: string },
  extra: Partial<Occurrence> = {},
): Occurrence {
  return {
    eventId: "0190f3a0-0000-7000-8000-000000000001",
    calendarId: "0190f3a0-0000-7000-8000-000000000002",
    sourceEventId: "0190f3a0-0000-7000-8000-000000000001",
    originalStart: title,
    recurring: false,
    title,
    description: null,
    location: null,
    when:
      "allDay" in when
        ? {
            allDay: true,
            startDate: Temporal.PlainDate.from(when.startDate),
            endDate: Temporal.PlainDate.from(when.endDate),
          }
        : {
            allDay: false,
            start: Temporal.PlainDateTime.from(when.start).toZonedDateTime(ZONE).toInstant(),
            end: Temporal.PlainDateTime.from(when.end).toZonedDateTime(ZONE).toInstant(),
            tzid: ZONE,
          },
    memberIds: [],
    color: "sky",
    source: "local",
    ...extra,
  };
}

describe("agendaRange", () => {
  it("DASH-1: reads today through the week ahead, cut at the household's midnights", () => {
    expect(agendaRange(TODAY, ZONE)).toEqual({
      start: "2031-03-12T04:00:00Z",
      end: Temporal.PlainDate.from("2031-03-16").toZonedDateTime(ZONE).toInstant().toString(),
    });
    expect(AHEAD_DAYS).toBe(3);
  });

  // #1799: a taller agenda card reads more days ahead, a shorter one fewer.
  it("DASH-2: reads as many days ahead as it's asked for", () => {
    expect(agendaRange(TODAY, ZONE, 0).end).toBe(
      Temporal.PlainDate.from("2031-03-13").toZonedDateTime(ZONE).toInstant().toString(),
    );
    expect(agendaRange(TODAY, ZONE, 7).end).toBe(
      Temporal.PlainDate.from("2031-03-20").toZonedDateTime(ZONE).toInstant().toString(),
    );
  });
});

describe("agendaOccurrences", () => {
  const school = occurrence(
    "School run",
    { start: "2031-03-12T08:15", end: "2031-03-12T08:45" },
    {
      memberIds: [SAM],
    },
  );
  const piano = occurrence(
    "Piano",
    { start: "2031-03-12T18:00", end: "2031-03-12T19:00" },
    {
      memberIds: [JO],
    },
  );
  const bins = occurrence("Bins", { allDay: true, startDate: "2031-03-12", endDate: "2031-03-13" });
  const dinner = occurrence(
    "Tacos",
    { allDay: true, startDate: "2031-03-12", endDate: "2031-03-13" },
    {
      source: "meal",
    },
  );
  const todo = occurrence(
    "Call the plumber",
    { start: "2031-03-12T09:00", end: "2031-03-12T09:30" },
    {
      source: "todo",
    },
  );

  // Home has a meals card and a to-dos card, so the agenda doesn't repeat them.
  it("DASH-1: leaves meals and to-dos to their own cards", () => {
    expect(agendaOccurrences([school, dinner, todo, bins], null).map((o) => o.title)).toEqual([
      "School run",
      "Bins",
    ]);
  });

  // As on the calendar: with a member's chip turned off, only the events of the members left on stay.
  it("DASH-3: follows the header's member chips as the calendar does", () => {
    expect(
      agendaOccurrences([school, piano, bins], null, new Set([SAM])).map((o) => o.title),
    ).toEqual(["School run"]);
  });

  it("DSP-2: leaves out what a display hides, as its calendar does, but keeps the household's own", () => {
    expect(agendaOccurrences([school, piano, bins], new Set([JO])).map((o) => o.title)).toEqual([
      "Piano",
      "Bins",
    ]);
  });
});

describe("aheadDays", () => {
  it("DASH-1: gives each of the next three days its events, all-day first, then by start", () => {
    const occurrences = [
      occurrence("Football", { start: "2031-03-14T10:00", end: "2031-03-14T11:30" }),
      occurrence("Dentist", { start: "2031-03-13T09:00", end: "2031-03-13T09:30" }),
      occurrence("Grandma visits", {
        allDay: true,
        startDate: "2031-03-14",
        endDate: "2031-03-16",
      }),
      // Late on the 15th in New York is the 16th in UTC: the household's clock decides the day.
      occurrence("Late film", { start: "2031-03-15T22:00", end: "2031-03-15T23:30" }),
      occurrence("Today's", { start: "2031-03-12T10:00", end: "2031-03-12T11:00" }),
    ];
    expect(
      aheadDays(occurrences, TODAY, ZONE).map(({ day, occurrences: list }) => [
        day.toString(),
        list.map((o) => o.title),
      ]),
    ).toEqual([
      ["2031-03-13", ["Dentist"]],
      ["2031-03-14", ["Grandma visits", "Football"]],
      ["2031-03-15", ["Grandma visits", "Late film"]],
    ]);
    expect(aheadDays(occurrences, TODAY, ZONE, 1).map(({ day }) => day.toString())).toEqual([
      "2031-03-13",
    ]);
    expect(aheadDays(occurrences, TODAY, ZONE, 0)).toEqual([]);
  });
});
