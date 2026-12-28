// providers.int.test.ts: feeds in the shape each provider serves them, imported through the real sync from a local HTTP
// server.

// Google's and Apple's public holiday calendars as published, and family calendars in Google's, iCloud's, and Proton's
// styles. The expected times are worked out by hand from each zone's DST rules for 2032 (London 28 March and 31
// October, New York 14 March, Sydney 4 April and 3 October), not by Lantern's own code.

import { readFileSync } from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { Temporal, type Occurrence } from "@app/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { listOccurrences, updateEvent } from "../calendar/events";
import { getDb } from "../db";
import type { Principal } from "../principal";
import { subscribeCalendar, syncFeed } from "./sync";

const db = getDb();
const SECRET = "0123456789abcdef0123456789abcdef";
const fixture = (name: string) =>
  readFileSync(new URL(`fixtures/${name}`, import.meta.url), "utf8");

/** What the fake provider serves at each path; tests replace a body to simulate a change. */
const bodies = new Map<string, string>([
  ["/google-holidays.ics", fixture("google-us-holidays.ics")],
  ["/apple-holidays.ics", fixture("apple-us-holidays.ics")],
  ["/google-family.ics", fixture("google-family.ics")],
  ["/proton-family.ics", fixture("proton-family.ics")],
]);
let server: http.Server;
let base = "";
let admin: Principal;
const calendars = new Map<string, string>();
let now = Temporal.Instant.from("2032-03-01T12:00:00Z");

beforeAll(async () => {
  // Google answers with no ETag or Last-Modified, and `Cache-Control: no-store`, as its feeds do.
  server = http.createServer((request, response) => {
    const body = bodies.get(request.url ?? "");
    if (body === undefined) {
      response.writeHead(404).end();
      return;
    }
    response
      .writeHead(200, {
        "Content-Type": "text/calendar; charset=utf-8",
        "Cache-Control": "no-cache, no-store, max-age=0, must-revalidate",
      })
      .end(body);
  });
  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });
  base = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;

  await db.household.create({ data: { name: "The Okafors", timezone: "Europe/London" } });
  const ada = await db.member.create({ data: { name: "Ada", color: "coral", role: "admin" } });
  admin = { kind: "user", userId: "user-ada", memberId: ada.id, role: "admin" };
  for (const path of bodies.keys()) {
    const calendar = await subscribeCalendar(
      db,
      admin,
      { name: path, color: "sky", link: `${base}${path}` },
      options(),
    );
    calendars.set(path, calendar.id);
  }
});

afterAll(async () => {
  await new Promise((resolve) => {
    server.close(resolve);
  });
  await db.$disconnect();
});

// The fake provider is on 127.0.0.1, a private address: allowlisted here as APP_ALLOW_PRIVATE_FETCH would.
function options() {
  return { now, secret: SECRET, allowPrivateHosts: ["127.0.0.1"] };
}

// The occurrences of one feed's calendar between two instants.
async function occurrencesOf(path: string, start: string, end: string): Promise<Occurrence[]> {
  const all = await listOccurrences(db, admin, {
    start: Temporal.Instant.from(start),
    end: Temporal.Instant.from(end),
  });
  return all.filter((occurrence) => occurrence.calendarId === calendars.get(path));
}

// Each occurrence as "title start..end", in UTC for timed ones and as dates for all-day ones, sorted.
function describeAll(occurrences: Occurrence[]): string[] {
  return occurrences
    .map((occurrence) =>
      occurrence.when.allDay
        ? `${occurrence.title} ${occurrence.when.startDate.toString()}..${occurrence.when.endDate.toString()}`
        : `${occurrence.title} ${occurrence.when.start.toString()}..${occurrence.when.end.toString()}`,
    )
    .sort();
}

describe("Google", () => {
  it("imports the public US holidays calendar as published: one all-day event per holiday", async () => {
    const holidays = await occurrencesOf(
      "/google-holidays.ics",
      "2031-01-01T00:00:00Z",
      "2032-01-02T00:00:00Z",
    );
    expect(holidays).toHaveLength(27);
    expect(describeAll(holidays)).toContain("Thanksgiving Day 2031-11-27..2031-11-28");
    expect(describeAll(holidays)).toContain("Easter Sunday 2031-04-13..2031-04-14");
  });

  it("places a London series across the change to summer time, with its deleted and moved weeks", async () => {
    const swimming = (
      await occurrencesOf("/google-family.ics", "2032-03-01T00:00:00Z", "2032-05-01T00:00:00Z")
    ).filter((occurrence) => occurrence.title === "Swimming");
    // Tuesdays at 18:00 London: GMT until 28 March, BST after; the 23rd deleted; the 6th moved to Wednesday 18:30.
    expect(describeAll(swimming)).toEqual([
      "Swimming 2032-03-09T18:00:00Z..2032-03-09T19:00:00Z",
      "Swimming 2032-03-16T18:00:00Z..2032-03-16T19:00:00Z",
      "Swimming 2032-03-30T17:00:00Z..2032-03-30T18:00:00Z",
      "Swimming 2032-04-07T17:30:00Z..2032-04-07T18:30:00Z",
      "Swimming 2032-04-13T17:00:00Z..2032-04-13T18:00:00Z",
    ]);
  });

  it("keeps a New York series on New York time while London's clocks haven't changed yet", async () => {
    const calls = (
      await occurrencesOf("/google-family.ics", "2032-03-01T00:00:00Z", "2032-04-05T00:00:00Z")
    ).filter((occurrence) => occurrence.title === "Team call");
    // 09:00 New York every Monday: EST on the 8th, EDT from the 14th, whatever London's clocks say.
    expect(describeAll(calls)).toEqual([
      "Team call 2032-03-08T14:00:00Z..2032-03-08T14:30:00Z",
      "Team call 2032-03-15T13:00:00Z..2032-03-15T13:30:00Z",
      "Team call 2032-03-22T13:00:00Z..2032-03-22T13:30:00Z",
      "Team call 2032-03-29T13:00:00Z..2032-03-29T13:30:00Z",
    ]);
  });

  it("reads a time skipped by the spring change, and one repeated by the autumn change, as RFC 5545 says", async () => {
    const events = describeAll(
      await occurrencesOf("/google-family.ics", "2032-03-27T00:00:00Z", "2032-11-01T00:00:00Z"),
    );
    // 01:30 doesn't exist on 28 March: read with the offset before the gap (GMT), so 01:30Z, shown as 02:30 BST.
    expect(events).toContain("Night flight 2032-03-28T01:30:00Z..2032-03-28T02:30:00Z");
    // 01:30 happens twice on 31 October: the first (BST) is meant, 00:30Z; the end, 02:30, is after the change.
    expect(events).toContain("Late shift 2032-10-31T00:30:00Z..2032-10-31T02:30:00Z");
    // 21:00 BST to 01:00 BST the next day: across midnight.
    expect(events).toContain("Party at the Mensahs' 2032-05-01T20:00:00Z..2032-05-02T00:00:00Z");
  });

  it("keeps an all-day span's exclusive end", async () => {
    const events = describeAll(
      await occurrencesOf("/google-family.ics", "2032-02-01T00:00:00Z", "2032-03-01T00:00:00Z"),
    );
    expect(events).toEqual(["Half term 2032-02-14..2032-02-19"]);
  });

  it("turns Google's HTML notes into plain text", async () => {
    const call = await db.event.findFirstOrThrow({
      where: { calendarId: calendars.get("/google-family.ics"), title: "Team call" },
    });
    expect(call.description).toBe(
      "Weekly sync with the New York office.\n\nJoin with Google Meet: meet.google.com/abc-defg-hij (https://meet.google.com/abc-defg-hij)",
    );
  });

  // Google stamps every event with the time of the request, so each fetch's bytes differ from the last. Only real
  // changes may be written; otherwise every sync would bump every event and notify every screen.
  it("writes nothing when only Google's DTSTAMPs changed", async () => {
    const calendarId = calendars.get("/google-family.ics");
    const before = await db.event.findMany({ where: { calendarId }, orderBy: { id: "asc" } });
    bodies.set(
      "/google-family.ics",
      fixture("google-family.ics").replaceAll(
        "DTSTAMP:20320301T120000Z",
        "DTSTAMP:20320301T121500Z",
      ),
    );
    now = now.add({ minutes: 15 });
    await syncFeed(db, calendarId ?? "", options());
    const after = await db.event.findMany({ where: { calendarId }, orderBy: { id: "asc" } });
    expect(after.map((e) => [e.id, e.sequence, e.updatedAt.toISOString()])).toEqual(
      before.map((e) => [e.id, e.sequence, e.updatedAt.toISOString()]),
    );
  });
});

describe("Apple", () => {
  it("imports the public US holidays calendar as published: yearly rules that end after five years", async () => {
    const holidays = describeAll(
      await occurrencesOf("/apple-holidays.ics", "2025-01-01T00:00:00Z", "2031-01-01T00:00:00Z"),
    );
    // Apple's file starts in 2025 with COUNT=5, so each holiday recurs to 2029 and stops.
    expect(holidays.filter((holiday) => holiday.startsWith("New Year’s Day"))).toEqual(
      [2025, 2026, 2027, 2028, 2029].map(
        (year) => `New Year’s Day ${String(year)}-01-01..${String(year)}-01-02`,
      ),
    );
    // The third Monday of January, by BYDAY=3MO;BYMONTH=1.
    expect(holidays.filter((holiday) => holiday.startsWith("Martin Luther King"))).toEqual([
      "Martin Luther King Jr. Day 2025-01-20..2025-01-21",
      "Martin Luther King Jr. Day 2026-01-19..2026-01-20",
      "Martin Luther King Jr. Day 2027-01-18..2027-01-19",
      "Martin Luther King Jr. Day 2028-01-17..2028-01-18",
      "Martin Luther King Jr. Day 2029-01-15..2029-01-16",
    ]);
  });
});

describe("Proton", () => {
  it("places a Sydney series across the end of summer time, with a cancelled and a moved week", async () => {
    const piano = (
      await occurrencesOf("/proton-family.ics", "2032-03-20T00:00:00Z", "2032-04-20T00:00:00Z")
    ).filter((occurrence) => occurrence.title === "Piano");
    // Thursdays 16:00 Sydney: AEDT (+11) until 4 April, AEST (+10) after; the 1st moved to Friday 17:00; the 8th
    // cancelled with STATUS:CANCELLED.
    expect(describeAll(piano)).toEqual([
      "Piano 2032-03-25T05:00:00Z..2032-03-25T05:45:00Z",
      "Piano 2032-04-02T06:00:00Z..2032-04-02T06:45:00Z",
      "Piano 2032-04-15T06:00:00Z..2032-04-15T06:45:00Z",
    ]);
  });

  it("places an overnight event across the start of summer time, an all-day span, and a UTC time", async () => {
    const events = describeAll(
      await occurrencesOf("/proton-family.ics", "2032-04-09T00:00:00Z", "2032-10-04T00:00:00Z"),
    );
    // 23:30 AEST to 03:30 AEDT: the clocks skip 02:00–03:00, so three hours, not four.
    expect(events).toContain("Sleepover 2032-10-02T13:30:00Z..2032-10-02T16:30:00Z");
    expect(events).toContain("School camp 2032-04-10..2032-04-13");
    expect(events).toContain("Call with Grandma 2032-06-01T09:00:00Z..2032-06-01T09:30:00Z");
  });

  it("keeps a member assignment through a sync that renames the series and drops another event", async () => {
    const calendarId = calendars.get("/proton-family.ics") ?? "";
    const piano = await db.event.findFirstOrThrow({
      where: { calendarId, title: "Piano", recurrenceId: null },
    });
    if (admin.kind !== "user" || admin.memberId === null) {
      throw new Error("The admin has a member.");
    }
    await updateEvent(db, admin, piano.id, { memberIds: [admin.memberId] });

    const original = fixture("proton-family.ics");
    const sleepover =
      /BEGIN:VEVENT\r\nUID:Hn5Bc1xT9wQz3rMv7kLp2sYd8GaFe4Ju@proton\.me[\s\S]*?END:VEVENT\r\n/;
    bodies.set(
      "/proton-family.ics",
      original.replaceAll("SUMMARY:Piano\r\n", "SUMMARY:Piano lesson\r\n").replace(sleepover, ""),
    );
    now = now.add({ minutes: 15 });
    expect(await syncFeed(db, calendarId, options())).toBe("updated");

    const after = await db.event.findUniqueOrThrow({
      where: { id: piano.id },
      include: { members: true },
    });
    expect(after.title).toBe("Piano lesson");
    expect(after.members.map((member) => member.memberId)).toEqual([admin.memberId]);
    const titles = describeAll(
      await occurrencesOf("/proton-family.ics", "2032-09-01T00:00:00Z", "2032-11-01T00:00:00Z"),
    );
    expect(titles.some((title) => title.startsWith("Sleepover"))).toBe(false);
  });
});
