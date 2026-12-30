// parse.test.ts: the iCalendar parser on a real iCloud feed (Apple's US holidays) and on a family calendar in iCloud's
// published shape: series with exceptions, overrides, and cancellations.

// All-day, multi-day, and midnight-crossing events; IANA, UTC, floating, and Outlook-style zones; missing UIDs and
// ends; overrides whose series isn't in the file.

import { readFileSync } from "node:fs";
import { Temporal } from "@app/shared";
import { describe, expect, it } from "vitest";
import { spanOf } from "../calendar/span";
import { FeedError } from "./fetch";
import { parseFeed, type ParsedEvent } from "./parse";

const fixture = (name: string) =>
  readFileSync(new URL(`fixtures/${name}`, import.meta.url), "utf8");
const HOUSEHOLD = "Europe/London";

/**
 * The timed range of an event, as UTC strings.
 *
 * @param event - The event.
 * @returns Its start, end, and zone.
 * @throws Error when the event is missing or all-day.
 */
function timed(event: ParsedEvent | undefined) {
  if (event?.when.allDay !== false) throw new Error("Expected a timed event.");
  return {
    start: event.when.start.toString(),
    end: event.when.end.toString(),
    tzid: event.when.tzid,
  };
}

describe("parseFeed on Apple's US holidays (a real iCloud feed)", () => {
  const feed = parseFeed(fixture("apple-us-holidays.ics"), HOUSEHOLD);

  it("reads every event as all-day, with the calendar's name and Apple's yearly rules", () => {
    expect(feed.name).toBe("US Holidays");
    expect(feed.events).toHaveLength(12);
    expect(feed.skipped).toBe(0);
    expect(feed.events.every((event) => event.when.allDay)).toBe(true);
    const newYear = feed.events.find((event) => event.title === "New Year’s Day");
    expect(newYear?.when).toEqual({
      allDay: true,
      startDate: Temporal.PlainDate.from("2025-01-01"),
      endDate: Temporal.PlainDate.from("2025-01-02"),
    });
    expect(newYear?.rrule).toBe("FREQ=YEARLY;COUNT=5");
    expect(feed.events.some((event) => event.rrule?.includes("BYDAY=3MO") === true)).toBe(true);
  });
});

describe("parseFeed on an iCloud-style family calendar", () => {
  const feed = parseFeed(fixture("icloud-family.ics"), HOUSEHOLD);
  const find = (title: string, override = false) =>
    feed.events.find(
      (event) => event.title === title && (event.recurrenceId !== null) === override,
    );

  it("names the calendar and keeps every event but none twice", () => {
    expect(feed.name).toBe("Rivera Family (iCloud)");
    expect(feed.skipped).toBe(0);
    // Nine events and one override; the cancelled occurrence became an EXDATE.
    expect(feed.events).toHaveLength(10);
  });

  it("reads the series in its zone, with its EXDATE and its cancelled occurrence as exceptions", () => {
    const soccer = find("Soccer practice");
    expect(soccer?.rrule).toBe("FREQ=WEEKLY;BYDAY=TU,TH");
    expect(timed(soccer)).toEqual({
      start: "2031-10-07T21:00:00Z",
      end: "2031-10-07T22:30:00Z",
      tzid: "America/New_York",
    });
    expect([...(soccer?.exdates ?? [])].sort()).toEqual([
      "2031-10-16T21:00:00Z",
      "2031-10-23T21:00:00Z",
    ]);
    expect(soccer?.location).toBe("Prospect Park, Long Meadow");
  });

  it("keys the moved occurrence by its original start", () => {
    const moved = find("Soccer practice (late start)", true);
    expect(moved?.uid).toBe(find("Soccer practice")?.uid);
    expect(moved?.recurrenceId).toBe("2031-10-21T21:00:00Z");
    expect(moved?.rrule).toBeNull();
    expect(timed(moved).start).toBe("2031-10-21T22:00:00Z");
  });

  it("reads all-day, multi-day, and midnight-crossing events", () => {
    expect(find("Camping trip")?.when).toEqual({
      allDay: true,
      startDate: Temporal.PlainDate.from("2031-10-10"),
      endDate: Temporal.PlainDate.from("2031-10-13"),
    });
    expect(find("Camping trip")?.description).toBe("Pack the tent.\nAnd the marshmallows.");
    expect(timed(find("Late flight home"))).toEqual({
      start: "2031-10-16T02:30:00Z",
      end: "2031-10-16T05:30:00Z",
      tzid: "America/New_York",
    });
  });

  it("reads UTC times in UTC, floating ones in the household's zone, and an Outlook zone through its VTIMEZONE", () => {
    expect(timed(find("Dentist"))).toEqual({
      start: "2031-10-20T14:00:00Z",
      end: "2031-10-20T15:00:00Z",
      tzid: "UTC",
    });
    // 09:00 on the London wall clock in British Summer Time.
    expect(timed(find("Pancake breakfast"))).toEqual({
      start: "2031-10-22T08:00:00Z",
      end: "2031-10-22T09:00:00Z",
      tzid: HOUSEHOLD,
    });
    // 12:00 Eastern Daylight Time, which "Eastern Standard Time"'s VTIMEZONE says it is in October.
    expect(timed(find("Lunch with Grandma"))).toEqual({
      start: "2031-10-24T16:00:00Z",
      end: "2031-10-24T17:00:00Z",
      tzid: HOUSEHOLD,
    });
  });

  it("makes a stable UID when there is none, gives an endless event a minute, and drops a rule it can't expand", () => {
    const bakeSale = find("Bake sale drop-off");
    expect(bakeSale?.uid).toMatch(/^lantern-[0-9a-f]{32}$/);
    expect(
      parseFeed(fixture("icloud-family.ics"), HOUSEHOLD).events.find(
        (e) => e.title === "Bake sale drop-off",
      )?.uid,
    ).toBe(bakeSale?.uid);
    const plumber = timed(find("Call the plumber"));
    expect(
      Temporal.Instant.from(plumber.start)
        .until(Temporal.Instant.from(plumber.end))
        .total("minutes"),
    ).toBe(1);
    const medicine = find("Medicine");
    expect(medicine?.rrule).toBeNull();
    expect(medicine?.exdates).toEqual([]);
  });
});

describe("parseFeed on overrides whose series isn't in the file", () => {
  // Outlook sends a changed occurrence, or an invite to one occurrence, as an override alone (#1363).
  const lone = (recurrence: string, start: string, end: string) =>
    [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "PRODID:-//Test//EN",
      "BEGIN:VEVENT",
      "UID:club@example.org",
      "SEQUENCE:1",
      recurrence,
      start,
      end,
      "SUMMARY:Chess club",
      "END:VEVENT",
      "BEGIN:VEVENT",
      "UID:club@example.org",
      "SEQUENCE:1",
      recurrence.replace("1111", "1118"),
      start.replace("1111", "1118"),
      end.replace("1111", "1118"),
      "SUMMARY:Chess club",
      "END:VEVENT",
      "END:VCALENDAR",
      "",
    ].join("\r\n");

  it("keeps each one's key, in the form its RECURRENCE-ID's type gives, and both forms beside it", () => {
    const { events } = parseFeed(
      lone(
        "RECURRENCE-ID;TZID=Europe/London:20261111T160000",
        "DTSTART;TZID=Europe/London:20261111T170000",
        "DTEND;TZID=Europe/London:20261111T180000",
      ),
      HOUSEHOLD,
    );
    // Two occurrences of one series both stay: neither is taken for the other.
    expect(events.map((event) => [event.recurrenceId, event.lone, event.rrule])).toEqual([
      ["2026-11-11T16:00:00Z", { date: "2026-11-11", instant: "2026-11-11T16:00:00Z" }, null],
      ["2026-11-18T16:00:00Z", { date: "2026-11-18", instant: "2026-11-18T16:00:00Z" }, null],
    ]);
    expect(timed(events[0]).start).toBe("2026-11-11T17:00:00Z");
  });

  it("keys a date RECURRENCE-ID as a date, an all-day series' form", () => {
    const { events } = parseFeed(
      lone(
        "RECURRENCE-ID;VALUE=DATE:20261111",
        "DTSTART;VALUE=DATE:20261111",
        "DTEND;VALUE=DATE:20261112",
      ),
      HOUSEHOLD,
    );
    expect(events[0]?.recurrenceId).toBe("2026-11-11");
    expect(events[0]?.lone?.date).toBe("2026-11-11");
  });

  it("leaves an override with its series in the file as before", () => {
    const { events } = parseFeed(fixture("icloud-family.ics"), HOUSEHOLD);
    expect(events.every((event) => event.lone === null)).toBe(true);
  });
});

describe("parseFeed on a repeat rule whose day never comes", () => {
  // Issue #2112: kept as any rule is, since its first day is real; the calendar ends the series there.
  it("keeps the event and gives it bounds", () => {
    const text = [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "BEGIN:VEVENT",
      "UID:never",
      "DTSTART;VALUE=DATE:20261201",
      "RRULE:FREQ=DAILY;BYMONTH=2;BYMONTHDAY=30;COUNT=5",
      "END:VEVENT",
      "END:VCALENDAR",
    ].join("\r\n");

    const [event] = parseFeed(text, HOUSEHOLD).events;

    expect(event?.rrule).toBe("FREQ=DAILY;COUNT=5;BYMONTH=2;BYMONTHDAY=30");
    expect(event === undefined ? undefined : spanOf(event).spanEnd).toBeNull();
  });
});

describe("parseFeed on something that isn't a calendar", () => {
  it.each(["<html><body>Sign in</body></html>", "BEGIN:VCARD\r\nEND:VCARD\r\n"])(
    "refuses %j",
    (text) => {
      expect(() => parseFeed(text, HOUSEHOLD)).toThrow(FeedError);
    },
  );
});
