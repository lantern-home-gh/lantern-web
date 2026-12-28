// holidays.test.ts: holiday calendars' occurrences, computed offline by date-holidays.

// Regional holidays (Scotland's St Andrew's Day), movable ones (Good Friday from Easter), substitute days, observances
// only when asked for, names in the household's language, the household's zone deciding the range, and stable
// UUID-shaped ids.

import { Temporal, type MemberColor } from "@app/shared";
import { describe, expect, it } from "vitest";
import { holidayId, holidayOccurrences, type HolidayCalendar } from "./holidays";

const CAL = "0190f3a0-0000-7000-8000-0000000000aa";
const MAYA = "member-maya";
const colors = new Map<string, MemberColor>([[MAYA, "coral"]]);

const calendar = (rest: Partial<HolidayCalendar>): HolidayCalendar => ({
  id: CAL,
  country: "GB",
  region: "SCT",
  types: ["public", "bank"],
  color: "slate",
  defaultMemberIds: [],
  ...rest,
});

const year2032 = {
  start: Temporal.Instant.from("2032-01-01T00:00:00Z"),
  end: Temporal.Instant.from("2033-01-01T00:00:00Z"),
};

const dated = async (cal: HolidayCalendar, locale = "en-GB", timeZone = "Europe/London") =>
  (await holidayOccurrences([cal], year2032, { timeZone, locale }, colors)).map((occurrence) =>
    occurrence.when.allDay
      ? `${occurrence.when.startDate.toString()} ${occurrence.title}`
      : occurrence.title,
  );

describe("holidayOccurrences", () => {
  it("gives Scotland its own holidays, movable ones from Easter, and substitute days", async () => {
    const days = await dated(calendar({}));
    expect(days).toContain("2032-11-30 St Andrew’s Day");
    expect(days).toContain("2032-01-02 January 2nd");
    expect(days).toContain("2032-03-26 Good Friday");
    expect(days).toContain("2032-12-27 Christmas Day (substitute day)");
    // England's Easter Monday isn't a Scottish bank holiday.
    expect(days).not.toContain("2032-03-29 Easter Monday");
  });

  it("adds observances only when the calendar asks for them", async () => {
    const without = await dated(calendar({ country: "US", region: null }), "en-US");
    const withThem = await dated(
      calendar({ country: "US", region: null, types: ["public", "bank", "observance"] }),
      "en-US",
    );
    expect(without.some((day) => day.endsWith("Halloween"))).toBe(false);
    expect(withThem).toContain("2032-10-31 Halloween");
  });

  it("names holidays in the household's language", async () => {
    const days = await dated(calendar({ country: "DE", region: "BY" }), "de-DE", "Europe/Berlin");
    expect(days).toContain("2032-01-01 Neujahr");
  });

  it("keeps to the range, read in the household's zone, and colours by the calendar's usual members", async () => {
    // 1 January in Sydney starts on 31 December in UTC.
    const found = await holidayOccurrences(
      [calendar({ defaultMemberIds: [MAYA] })],
      {
        start: Temporal.Instant.from("2031-12-31T13:00:00Z"),
        end: Temporal.Instant.from("2032-01-01T13:00:00Z"),
      },
      { timeZone: "Australia/Sydney", locale: "en-GB" },
      colors,
    );
    expect(found.map((o) => [o.title, o.memberIds, o.color, o.source])).toEqual([
      ["New Year's Day", [MAYA], "coral", "holiday"],
    ]);
  });
});

describe("holidayId", () => {
  it("is the same for the same holiday, different for another, and shaped as a version 8 UUID", () => {
    const day = Temporal.PlainDate.from("2032-11-30");
    const id = holidayId(CAL, day, "St Andrew’s Day");
    expect(holidayId(CAL, day, "St Andrew’s Day")).toBe(id);
    expect(holidayId(CAL, day.add({ days: 1 }), "St Andrew’s Day")).not.toBe(id);
    expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });
});
