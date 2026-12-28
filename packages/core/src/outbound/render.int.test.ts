// render.int.test.ts: outbound feeds round-trip through ical.js.

// A feed rendered from a household's events, expanded by ical.js with only the feed's own VTIMEZONEs to go on, gives
// the same occurrences as Lantern's calendar (a London series across the clock change with a deleted and a moved week,
// a multi-day all-day event, a New York event), and birthdays and holidays come out as calendar apps should read them.
// Also: members' feeds follow rules, notes and imported calendars stay out unless asked for, and hidden events never go
// out; and #160's provider fixtures, imported and fed back out, round-trip too.

import { Temporal } from "@app/shared";
import ICAL from "ical.js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { createCalendar, createHolidayCalendar } from "../calendar/calendars";
import { createEvent, deleteEvent, listOccurrences, updateEvent } from "../calendar/events";
import { createMemberRule } from "../calendar/member-rules";
import { getDb } from "../db";
import { parseFeed } from "../feeds/parse";
import { importEvents } from "../feeds/sync";
import type { Principal } from "../principal";
import { renderFeed, type OutboundFeedConfig } from "./render";

const db = getDb();
const NOW = Temporal.Instant.from("2032-03-01T12:00:00Z");
const RANGE = {
  start: Temporal.Instant.from("2032-03-01T00:00:00Z"),
  end: Temporal.Instant.from("2032-05-01T00:00:00Z"),
};
const FAMILY: OutboundFeedConfig = {
  name: "Okafors",
  memberIds: null,
  includeImported: false,
  includeNotes: false,
};
let admin: Principal;
const ids = { ada: "", sam: "", kit: "" };

beforeAll(async () => {
  await db.household.create({ data: { name: "The Okafors", timezone: "Europe/London" } });
  const ada = await db.member.create({ data: { name: "Ada", color: "coral", role: "admin" } });
  const sam = await db.member.create({ data: { name: "Sam", color: "mint", role: "adult" } });
  const kit = await db.member.create({
    data: { name: "Kit", color: "sky", role: "child", birthday: new Date("2016-02-29T00:00:00Z") },
  });
  Object.assign(ids, { ada: ada.id, sam: sam.id, kit: kit.id });
  admin = { kind: "user", userId: "user-ada", memberId: ada.id, role: "admin" };

  const family = await createCalendar(db, admin, {
    name: "Family",
    color: "slate",
    visible: true,
    defaultMemberIds: [ada.id],
  });
  await db.calendar.create({ data: { kind: "birthdays", name: "Birthdays", color: "sky" } });
  const timed = (title: string, start: string, end: string, tzid: string) => ({
    calendarId: family.id,
    title,
    when: {
      allDay: false as const,
      start: Temporal.PlainDateTime.from(start).toZonedDateTime(tzid).toInstant(),
      end: Temporal.PlainDateTime.from(end).toZonedDateTime(tzid).toInstant(),
      tzid,
    },
  });
  // Tuesdays 18:00 London from 9 March, six weeks, across the clock change on 28 March.
  const swimming = await createEvent(db, admin, {
    ...timed("Swimming", "2032-03-09T18:00", "2032-03-09T19:00", "Europe/London"),
    description: "Bring goggles",
    rrule: "FREQ=WEEKLY;COUNT=6",
  });
  await deleteEvent(db, admin, swimming.id, { scope: "this", instance: "2032-03-23T18:00:00Z" });
  await updateEvent(
    db,
    admin,
    swimming.id,
    {
      when: {
        allDay: false,
        start: Temporal.Instant.from("2032-04-07T17:30:00Z"),
        end: Temporal.Instant.from("2032-04-07T18:30:00Z"),
        tzid: "Europe/London",
      },
    },
    { scope: "this", instance: "2032-04-06T17:00:00Z" },
  );
  await createEvent(db, admin, {
    calendarId: family.id,
    title: "Half term",
    when: {
      allDay: true,
      startDate: Temporal.PlainDate.from("2032-04-12"),
      endDate: Temporal.PlainDate.from("2032-04-15"),
    },
  });
  await createEvent(db, admin, {
    ...timed("Call with Grandpa", "2032-03-15T09:00", "2032-03-15T09:30", "America/New_York"),
    memberIds: [kit.id],
  });
  await createEvent(
    db,
    admin,
    timed("Piano", "2032-03-17T16:00", "2032-03-17T16:45", "Europe/London"),
  );
  await createMemberRule(db, admin, {
    pattern: "piano",
    matchType: "contains",
    memberIds: [sam.id],
  });
  const secret = await createEvent(
    db,
    admin,
    timed("Surprise party", "2032-03-20T19:00", "2032-03-20T22:00", "Europe/London"),
  );
  await db.event.update({ where: { id: secret.id }, data: { hidden: true } });
  const imported = await db.calendar.create({
    data: { kind: "feed", name: "Work", color: "lime" },
  });
  await db.event.create({
    data: {
      calendarId: imported.id,
      uid: "standup@work.example",
      title: "Standup",
      source: "feed",
      allDay: false,
      startAt: new Date("2032-03-16T09:00:00Z"),
      endAt: new Date("2032-03-16T09:15:00Z"),
      tzid: "UTC",
      spanStart: new Date("2032-03-16T09:00:00Z"),
      spanEnd: new Date("2032-03-16T09:15:00Z"),
    },
  });
  await createHolidayCalendar(db, admin, {
    name: "Scotland",
    color: "slate",
    country: "GB",
    region: "SCT",
    observances: false,
    defaultMemberIds: [],
  });
});

afterAll(async () => {
  await db.$disconnect();
});

/**
 * Expands a feed with ical.js alone: the feed's VTIMEZONEs are the only zone data it has, so a wrong one shows.
 *
 * @param text - The feed.
 * @param range - The window.
 * @param range.start - Its start.
 * @param range.end - Its end, exclusive.
 * @returns "title start" for each occurrence, starts as UTC instants or dates.
 */
function expandWithIcal(
  text: string,
  range: { start: Temporal.Instant; end: Temporal.Instant },
): string[] {
  const root = new ICAL.Component(ICAL.parse(text) as unknown[]);
  for (const zone of root.getAllSubcomponents("vtimezone")) {
    ICAL.TimezoneService.register(new ICAL.Timezone(zone));
  }
  const vevents = root.getAllSubcomponents("vevent");
  const found: string[] = [];
  const label = (title: string, time: ICAL.Time) =>
    time.isDate
      ? `${title} ${time.toString().slice(0, 10)}`
      : `${title} ${Temporal.Instant.fromEpochMilliseconds(time.toUnixTime() * 1000).toString()}`;
  const inRange = (time: ICAL.Time) => {
    const instant = time.isDate
      ? Temporal.PlainDate.from(time.toString().slice(0, 10))
          .toZonedDateTime("Europe/London")
          .toInstant()
      : Temporal.Instant.fromEpochMilliseconds(time.toUnixTime() * 1000);
    return (
      Temporal.Instant.compare(instant, range.start) >= 0 &&
      Temporal.Instant.compare(instant, range.end) < 0
    );
  };
  for (const master of vevents.filter((vevent) => !vevent.hasProperty("recurrence-id"))) {
    const event = new ICAL.Event(master);
    for (const exception of vevents) {
      if (
        exception.hasProperty("recurrence-id") &&
        exception.getFirstPropertyValue("uid") === event.uid
      ) {
        event.relateException(exception);
      }
    }
    if (!event.isRecurring()) {
      if (inRange(event.startDate)) found.push(label(event.summary, event.startDate));
      continue;
    }
    const iterator = event.iterator();
    for (;;) {
      // NOTE: ical.js's types say `next` always returns a time; it returns nothing once the series ends.
      const next = iterator.next() as ICAL.Time | null | undefined;
      if (next === null || next === undefined) break;
      const details = event.getOccurrenceDetails(next);
      if (!inRange(details.startDate)) {
        if (next.year > range.end.toZonedDateTimeISO("UTC").year) break;
        continue;
      }
      found.push(label(details.item.summary, details.startDate));
    }
  }
  return found.sort();
}

describe("renderFeed", () => {
  it("round-trips through ical.js: the same occurrences as Lantern's own calendar", async () => {
    const text = await renderFeed(db, FAMILY, { now: NOW });
    const lantern = (await listOccurrences(db, admin, RANGE))
      .filter((occurrence) => occurrence.source === "local")
      .map((occurrence) =>
        occurrence.when.allDay
          ? `${occurrence.title} ${occurrence.when.startDate.toString()}`
          : `${occurrence.title} ${occurrence.when.start.toString()}`,
      );
    const fromFeed = expandWithIcal(text, RANGE).filter(
      (line) =>
        !line.startsWith("🎂") && !/St |Good Friday|Easter|May Day|bank holiday/i.test(line),
    );
    expect(fromFeed).toEqual(lantern.sort());
    // And the cases spelled out: GMT before 28 March, BST after; the 23rd deleted; the 6th moved to the 7th.
    expect(fromFeed).toEqual(
      expect.arrayContaining([
        "Swimming 2032-03-16T18:00:00Z",
        "Swimming 2032-03-30T17:00:00Z",
        "Swimming 2032-04-07T17:30:00Z",
        "Call with Grandpa 2032-03-15T13:00:00Z",
        "Half term 2032-04-12",
      ]),
    );
    expect(fromFeed.some((line) => line.startsWith("Swimming 2032-03-23"))).toBe(false);
  });

  it("writes zones, dates, and rules the way calendar apps read them", async () => {
    const text = await renderFeed(db, FAMILY, { now: NOW });
    expect(text).toMatch(/^BEGIN:VCALENDAR\r\n/);
    expect(text).toContain("X-WR-CALNAME:Okafors\r\n");
    expect(text).toContain("BEGIN:VTIMEZONE\r\nTZID:America/New_York\r\n");
    expect(text).toContain("BEGIN:VTIMEZONE\r\nTZID:Europe/London\r\n");
    expect(text).toContain("DTSTART;TZID=Europe/London:20320309T180000\r\n");
    expect(text).toContain("EXDATE;TZID=Europe/London:20320323T180000\r\n");
    expect(text).toContain("RECURRENCE-ID;TZID=Europe/London:20320406T180000\r\n");
    expect(text).toContain("DTSTART;VALUE=DATE:20320412\r\n");
    // Kit was born on 29 February: the last day of February in other years.
    expect(text).toContain("RRULE:FREQ=YEARLY;BYMONTH=2;BYMONTHDAY=-1\r\n");
    const birthdays = expandWithIcal(text, {
      start: Temporal.Instant.from("2033-01-01T00:00:00Z"),
      end: Temporal.Instant.from("2033-12-31T00:00:00Z"),
    }).filter((line) => line.startsWith("🎂"));
    expect(birthdays).toEqual(["🎂 Kit 2033-02-28"]);
    expect(text).toContain("SUMMARY:St Andrew’s Day\r\n");
  });

  it("leaves hidden events out always, and notes and imported calendars unless asked", async () => {
    const plain = await renderFeed(db, FAMILY, { now: NOW });
    expect(plain).not.toContain("Surprise party");
    expect(plain).not.toContain("Bring goggles");
    expect(plain).not.toContain("Standup");
    const everything = await renderFeed(
      db,
      { ...FAMILY, includeNotes: true, includeImported: true },
      { now: NOW },
    );
    expect(everything).not.toContain("Surprise party");
    expect(everything).toContain("DESCRIPTION:Bring goggles\r\n");
    expect(everything).toContain("SUMMARY:Standup\r\n");
  });

  it("gives a member's feed their events after rules, their birthday, and everyone's holidays", async () => {
    const sams = await renderFeed(db, { ...FAMILY, memberIds: [ids.sam] }, { now: NOW });
    const titles = [...sams.matchAll(/^SUMMARY:(.*)$/gmu)].map((match) => match[1]?.trim());
    expect(titles).toContain("Piano");
    expect(titles).not.toContain("Swimming");
    expect(titles).not.toContain("Call with Grandpa");
    expect(titles).not.toContain("🎂 Kit");
    expect(titles).toContain("St Andrew’s Day");
    const kits = await renderFeed(db, { ...FAMILY, memberIds: [ids.kit] }, { now: NOW });
    expect(kits).toContain("SUMMARY:Call with Grandpa\r\n");
    expect(kits).toContain("SUMMARY:🎂 Kit\r\n");
  });
});

describe("renderFeed with the provider fixtures", () => {
  it("round-trips Google's, Proton's, and iCloud's calendars once imported", async () => {
    for (const name of ["google-family.ics", "proton-family.ics", "icloud-family.ics"]) {
      const text = readFileSync(new URL(`../feeds/fixtures/${name}`, import.meta.url), "utf8");
      const calendar = await db.calendar.create({ data: { kind: "feed", name, color: "lime" } });
      const parsed = parseFeed(text, "Europe/London");
      await db.$transaction((tx) => importEvents(tx, calendar.id, parsed.events, NOW));
    }
    const wide = {
      start: Temporal.Instant.from("2031-09-01T00:00:00Z"),
      end: Temporal.Instant.from("2032-12-01T00:00:00Z"),
    };
    const feed = await renderFeed(db, { ...FAMILY, includeImported: true }, { now: NOW });
    const lantern = (await listOccurrences(db, admin, wide))
      .filter((occurrence) => occurrence.source === "local" || occurrence.source === "feed")
      .map((occurrence) =>
        occurrence.when.allDay
          ? `${occurrence.title} ${occurrence.when.startDate.toString()}`
          : `${occurrence.title} ${occurrence.when.start.toString()}`,
      )
      .sort();
    const fromFeed = expandWithIcal(feed, wide).filter(
      (line) =>
        !line.startsWith("🎂") && !holidayTitles(feed).some((title) => line.startsWith(title)),
    );
    expect(lantern.length).toBeGreaterThan(30);
    expect(fromFeed).toEqual(lantern);
  });
});

/**
 * The holidays' titles in a feed, which Lantern's own listing names the same but the comparison leaves aside.
 *
 * @param feed - The feed.
 * @returns The titles of its holiday events.
 */
function holidayTitles(feed: string): string[] {
  const root = new ICAL.Component(ICAL.parse(feed) as unknown[]);
  return root
    .getAllSubcomponents("vevent")
    .filter(
      (vevent) =>
        String(vevent.getFirstPropertyValue("uid")).endsWith("@lantern") &&
        vevent.getFirstPropertyValue("transp") === "TRANSPARENT",
    )
    .map((vevent) => String(vevent.getFirstPropertyValue("summary")));
}
