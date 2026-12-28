// sync.int.test.ts: subscribing to a calendar and keeping it in step against a real database and a local HTTP server
// standing in for iCloud, never the live network: subscribe imports the feed and stores the link encrypted.

// An unchanged feed changes nothing; a changed one updates, deletes, and revives events by UID; the events expand on
// the calendar; failures back off, and a recovery announces the calendar; due feeds are claimed; imported events can't
// be edited, but can be hidden, which survives syncs; and a feed's interval can change.

import { readFileSync } from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { Temporal, type ChangeNotice } from "@app/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createCalendar, updateCalendar } from "../calendar/calendars";
import {
  createEvent,
  deleteEvent,
  listHiddenEvents,
  listOccurrences,
  updateEvent,
} from "../calendar/events";
import { ChangeListener } from "../changes/listener";
import { publishChange } from "../changes/notify";
import { getDb } from "../db";
import { ForbiddenError, ValidationFailedError } from "../errors";
import { uuidv7 } from "../ids";
import { createLogger } from "../logger";
import type { Principal } from "../principal";
import { subscribeCalendar, syncDueFeeds, syncFeed } from "./sync";

const db = getDb();
const SECRET = "0123456789abcdef0123456789abcdef";
const FIXTURE = readFileSync(new URL("fixtures/icloud-family.ics", import.meta.url), "utf8");

/** What the fake iCloud serves next, and what it has been asked. */
const served = {
  status: 200,
  body: FIXTURE,
  etag: '"v1"',
  requests: [] as { url: string; ifNoneMatch?: string }[],
};
let server: http.Server;
let base = "";
let admin: Principal;
let adult: Principal;
let calendarId = "";
let now = Temporal.Instant.from("2031-10-01T12:00:00Z");
const notices: ChangeNotice[] = [];
let listener: ChangeListener;

/**
 * The status notices received so far: those naming the calendar alone, which only a sync's failure or recovery sends.
 *
 * @returns Them, in the order they were committed.
 */
const statusNotices = () =>
  notices.filter((notice) => notice.entities.length === 1 && notice.entities[0] === "calendar");

/**
 * Waits until every notice committed so far has arrived, by publishing a marker and waiting for it: notices reach a
 * listener in commit order, so once the marker is in, so is every notice written before it.
 */
async function settleNotices(): Promise<void> {
  const marker = uuidv7();
  await db.$transaction((tx) => publishChange(tx, ["household"], [marker]));
  await vi.waitFor(() => {
    expect(notices.some((notice) => notice.ids?.includes(marker))).toBe(true);
  });
}

beforeAll(async () => {
  server = http.createServer((request, response) => {
    const ifNoneMatch = request.headers["if-none-match"];
    served.requests.push({
      url: request.url ?? "",
      ifNoneMatch: typeof ifNoneMatch === "string" ? ifNoneMatch : undefined,
    });
    if (request.url === "/page.html") {
      response.writeHead(200, { "Content-Type": "text/html" }).end("<html>Sign in</html>");
      return;
    }
    if (served.status !== 200) {
      response.writeHead(served.status).end();
      return;
    }
    response
      .writeHead(200, { "Content-Type": "text/calendar; charset=utf-8", ETag: served.etag })
      .end(served.body);
  });
  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });
  base = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;

  await db.household.create({ data: { name: "The Riveras", timezone: "Europe/London" } });
  const jo = await db.member.create({ data: { name: "Jo", color: "coral", role: "admin" } });
  const sam = await db.member.create({ data: { name: "Sam", color: "sky", role: "adult" } });
  admin = { kind: "user", userId: "user-jo", memberId: jo.id, role: "admin" };
  adult = { kind: "user", userId: "user-sam", memberId: sam.id, role: "adult" };
  listener = new ChangeListener({
    connectionString: process.env.DATABASE_URL ?? "",
    logger: createLogger("feed-sync-test"),
  });
  listener.subscribe({ onChange: (notice) => notices.push(notice), onReset: () => undefined });
  await listener.start();
});

afterAll(async () => {
  await listener.stop();
  await new Promise((resolve) => {
    server.close(resolve);
  });
  await db.$disconnect();
});

// The fake iCloud is on 127.0.0.1, a private address: allowlisted here as APP_ALLOW_PRIVATE_FETCH would.
const options = () => ({ now, secret: SECRET, allowPrivateHosts: ["127.0.0.1"] });
const titles = async () =>
  (
    await db.event.findMany({ where: { calendarId, deletedAt: null }, orderBy: { title: "asc" } })
  ).map((e) => e.title);

describe("subscribeCalendar", () => {
  it("refuses anyone but an admin, a link that doesn't work, and one that isn't a calendar", async () => {
    await expect(
      subscribeCalendar(
        db,
        adult,
        { name: "Family", color: "sky", link: `${base}/family.ics` },
        options(),
      ),
    ).rejects.toBeInstanceOf(ForbiddenError);
    served.status = 404;
    await expect(
      subscribeCalendar(
        db,
        admin,
        { name: "Family", color: "sky", link: `${base}/family.ics` },
        options(),
      ),
    ).rejects.toMatchObject({ code: "not_found" });
    served.status = 200;
    await expect(
      subscribeCalendar(
        db,
        admin,
        { name: "Family", color: "sky", link: `${base}/page.html` },
        options(),
      ),
    ).rejects.toMatchObject({ code: "not_calendar" });
    // SPEC Section 9: without the allowlist, a link into the server's own network is refused before connecting.
    await expect(
      subscribeCalendar(
        db,
        admin,
        { name: "Family", color: "sky", link: `${base}/family.ics` },
        { now, secret: SECRET, allowPrivateHosts: [] },
      ),
    ).rejects.toMatchObject({ code: "private_address" });
    expect(await db.calendar.count({ where: { kind: "feed" } })).toBe(0);
  });

  it("imports the feed onto a feed calendar and keeps the link encrypted", async () => {
    const calendar = await subscribeCalendar(
      db,
      admin,
      { name: "Riveras on iCloud", color: "sky", link: `${base}/family.ics` },
      options(),
    );
    calendarId = calendar.id;
    expect(calendar).toMatchObject({
      kind: "feed",
      name: "Riveras on iCloud",
      color: "sky",
      visible: true,
    });
    expect(await db.event.count({ where: { calendarId, source: "feed" } })).toBe(10);
    const feed = await db.calendarFeed.findUniqueOrThrow({ where: { calendarId } });
    expect(feed.urlEncrypted).not.toContain("127.0.0.1");
    expect(feed).toMatchObject({ etag: '"v1"', failures: 0, errorCode: null, intervalMinutes: 15 });
    const audit = await db.auditLog.findFirstOrThrow({ where: { action: "calendar.subscribe" } });
    expect(audit.diff).toMatchObject({ host: "127.0.0.1", events: 10 });
  });
});

describe("syncFeed", () => {
  it("sends the ETag back and changes nothing when the feed hasn't changed", async () => {
    now = now.add({ minutes: 15 });
    served.requests.length = 0;
    expect(await syncFeed(db, calendarId, options())).toBe("unchanged");
    expect(served.requests[0]?.ifNoneMatch).toBe('"v1"');
    expect(await db.event.count({ where: { calendarId, sequence: { gt: 0 } } })).toBe(0);
  });

  it("updates a changed event, deletes a vanished one, and revives it when it comes back, keeping its id", async () => {
    const camping = await db.event.findFirstOrThrow({
      where: { calendarId, title: "Camping trip" },
    });
    served.body = FIXTURE.replace("SUMMARY:Dentist", "SUMMARY:Dentist (Maya)").replace(
      /BEGIN:VEVENT\r\nDTSTAMP:20311001T120000Z\r\nUID:7B2D9E10[\s\S]*?END:VEVENT\r\n/,
      "",
    );
    served.etag = '"v2"';
    now = now.add({ minutes: 15 });
    expect(await syncFeed(db, calendarId, options())).toBe("updated");
    expect(await titles()).toContain("Dentist (Maya)");
    expect(await titles()).not.toContain("Camping trip");
    const dentist = await db.event.findFirstOrThrow({
      where: { calendarId, title: "Dentist (Maya)" },
    });
    expect(dentist.sequence).toBe(1);
    // Untouched events keep their sequence.
    expect(await db.event.count({ where: { calendarId, sequence: { gt: 0 } } })).toBe(1);

    served.body = FIXTURE;
    served.etag = '"v3"';
    expect(await syncFeed(db, calendarId, options())).toBe("updated");
    const revived = await db.event.findFirstOrThrow({
      where: { calendarId, title: "Camping trip" },
    });
    expect(revived.id).toBe(camping.id);
    expect(revived.deletedAt).toBeNull();
  });

  it("puts the series on the calendar with its exceptions and its moved occurrence", async () => {
    const occurrences = await listOccurrences(db, admin, {
      start: Temporal.Instant.from("2031-10-13T00:00:00Z"),
      end: Temporal.Instant.from("2031-10-27T00:00:00Z"),
    });
    const soccer = occurrences
      .filter((occurrence) => occurrence.title.startsWith("Soccer practice"))
      .map((occurrence) => (occurrence.when.allDay ? "" : occurrence.when.start.toString()));
    // Tuesdays and Thursdays at 17:00 New York time: the 16th is an EXDATE, the 23rd was cancelled, and the 21st
    // moved to 18:00.
    expect(soccer).toEqual(["2031-10-14T21:00:00Z", "2031-10-21T22:00:00Z"]);
  });

  // Settings showed a recovered feed's old error until something else refreshed it (#1343), so the failure and the
  // recovery each announce the calendar, while a healthy feed's routine sync announces nothing.
  it("records a failure with its code and backs off, doubling, then recovers, announcing each change of status", async () => {
    await settleNotices();
    const before = statusNotices().length;
    served.status = 404;
    now = now.add({ minutes: 15 });
    expect(await syncFeed(db, calendarId, options())).toBe("failed");
    let feed = await db.calendarFeed.findUniqueOrThrow({ where: { calendarId } });
    expect(feed).toMatchObject({ failures: 1, errorCode: "not_found" });
    expect(
      Temporal.Instant.from(feed.nextSyncAt.toISOString()).equals(now.add({ minutes: 15 })),
    ).toBe(true);
    expect(await syncFeed(db, calendarId, options())).toBe("failed");
    feed = await db.calendarFeed.findUniqueOrThrow({ where: { calendarId } });
    expect(
      Temporal.Instant.from(feed.nextSyncAt.toISOString()).equals(now.add({ minutes: 30 })),
    ).toBe(true);
    // Events stay as they were while the feed is down.
    expect(await titles()).toContain("Camping trip");

    served.status = 200;
    expect(await syncFeed(db, calendarId, options())).toBe("unchanged");
    feed = await db.calendarFeed.findUniqueOrThrow({ where: { calendarId } });
    expect(feed).toMatchObject({ failures: 0, errorCode: null });
    now = now.add({ minutes: 15 });
    expect(await syncFeed(db, calendarId, options())).toBe("unchanged");
    await settleNotices();
    expect(statusNotices().slice(before)).toEqual(
      Array.from({ length: 3 }, () => ({ entities: ["calendar"], ids: [calendarId] })),
    );
  });

  it("announces the calendar beside the events when a failing feed recovers with changes", async () => {
    served.status = 500;
    now = now.add({ minutes: 15 });
    expect(await syncFeed(db, calendarId, options())).toBe("failed");
    await settleNotices();
    const before = notices.length;
    served.status = 200;
    served.body = FIXTURE.replace("SUMMARY:Dentist", "SUMMARY:Dentist (Leo)");
    served.etag = '"v4"';
    expect(await syncFeed(db, calendarId, options())).toBe("updated");
    await settleNotices();
    const since = notices.slice(before);
    expect(since).toContainEqual({ entities: ["calendar"], ids: [calendarId] });
    expect(since.some((notice) => notice.entities.includes("event"))).toBe(true);
    served.body = FIXTURE;
    served.etag = '"v5"';
    expect(await syncFeed(db, calendarId, options())).toBe("updated");
  });
});

describe("syncDueFeeds", () => {
  it("syncs a feed once it is due, and not before", async () => {
    expect(await syncDueFeeds(db, options())).toBe(0);
    now = now.add({ minutes: 16 });
    served.requests.length = 0;
    expect(await syncDueFeeds(db, options())).toBe(1);
    expect(served.requests).toHaveLength(1);
    expect(await syncDueFeeds(db, options())).toBe(0);
  });
});

describe("imported events", () => {
  it("take a member assignment for the whole series, which survives a sync that changes the event", async () => {
    const soccer = await db.event.findFirstOrThrow({
      where: { calendarId, title: "Soccer practice", recurrenceId: null },
    });
    if (admin.kind !== "user" || admin.memberId === null) {
      throw new Error("The admin has a member.");
    }
    await updateEvent(db, admin, soccer.id, { memberIds: [admin.memberId] });
    await expect(
      updateEvent(
        db,
        admin,
        soccer.id,
        { memberIds: [] },
        { scope: "this", instance: "2031-10-14T21:00:00Z" },
      ),
    ).rejects.toMatchObject({ code: "read_only_event" });

    served.body = FIXTURE.replace("SUMMARY:Soccer practice\r\n", "SUMMARY:Soccer training\r\n");
    served.etag = '"v4"';
    now = now.add({ minutes: 15 });
    expect(await syncFeed(db, calendarId, options())).toBe("updated");
    const after = await db.event.findUniqueOrThrow({
      where: { id: soccer.id },
      include: { members: true },
    });
    expect(after.title).toBe("Soccer training");
    expect(after.membersManual).toBe(true);
    expect(after.members.map((member) => member.memberId)).toEqual([admin.memberId]);
  });

  it("can't be edited or deleted in Lantern", async () => {
    const dentist = await db.event.findFirstOrThrow({ where: { calendarId, title: "Dentist" } });
    await expect(updateEvent(db, admin, dentist.id, { title: "Mine now" })).rejects.toMatchObject({
      code: "read_only_event",
    });
    await expect(deleteEvent(db, admin, dentist.id)).rejects.toBeInstanceOf(ValidationFailedError);
  });
});

describe("hiding an imported event (CAL-7)", () => {
  const soccerTimes = async () =>
    (
      await listOccurrences(db, admin, {
        start: Temporal.Instant.from("2031-10-13T00:00:00Z"),
        end: Temporal.Instant.from("2031-10-27T00:00:00Z"),
      })
    )
      .filter((occurrence) => occurrence.title.startsWith("Soccer"))
      .map((occurrence) => (occurrence.when.allDay ? "" : occurrence.when.start.toString()));

  it("takes the whole series off the calendar, its moved occurrence too, and survives syncs", async () => {
    served.body = FIXTURE;
    served.etag = '"hide-1"';
    now = now.add({ minutes: 15 });
    await syncFeed(db, calendarId, options());
    expect(await soccerTimes()).toEqual(["2031-10-14T21:00:00Z", "2031-10-21T22:00:00Z"]);
    const soccer = await db.event.findFirstOrThrow({
      where: { calendarId, uid: { contains: "SOCCER" }, recurrenceId: null },
    });

    await updateEvent(db, adult, soccer.id, { hidden: true });
    // The 21st is an override row; hiding the series hides it as well.
    expect(await soccerTimes()).toEqual([]);
    expect((await listHiddenEvents(db, adult, calendarId)).map((event) => event.id)).toEqual([
      soccer.id,
    ]);

    // A sync that changes the series, and moves another occurrence (a new override row), keeps it hidden.
    served.body = FIXTURE.replace(
      "SUMMARY:Soccer practice\r\n",
      "SUMMARY:Soccer training\r\n",
    ).replace(
      "END:VCALENDAR",
      [
        "BEGIN:VEVENT",
        "UID:5A3F1C2E-1111-4E2B-9A10-SOCCER@icloud.example",
        "RECURRENCE-ID;TZID=America/New_York:20311014T170000",
        "DTSTART;TZID=America/New_York:20311014T190000",
        "DTEND;TZID=America/New_York:20311014T203000",
        "SUMMARY:Soccer training (late)",
        "END:VEVENT",
        "END:VCALENDAR",
      ].join("\r\n"),
    );
    served.etag = '"hide-2"';
    now = now.add({ minutes: 15 });
    expect(await syncFeed(db, calendarId, options())).toBe("updated");
    expect(await soccerTimes()).toEqual([]);

    await updateEvent(db, adult, soccer.id, { hidden: false });
    expect(await soccerTimes()).toEqual(["2031-10-14T23:00:00Z", "2031-10-21T22:00:00Z"]);
    expect(await listHiddenEvents(db, adult, calendarId)).toEqual([]);
  });

  it("is for imported events only: a local one is deleted instead", async () => {
    const family = await createCalendar(db, admin, {
      name: "Family",
      color: "coral",
      visible: true,
      defaultMemberIds: [],
    });
    const local = await createEvent(db, admin, {
      calendarId: family.id,
      title: "Bake sale",
      when: {
        allDay: true,
        startDate: Temporal.PlainDate.from("2031-10-20"),
        endDate: Temporal.PlainDate.from("2031-10-21"),
      },
    });
    await expect(updateEvent(db, admin, local.id, { hidden: true })).rejects.toMatchObject({
      code: "not_imported",
    });
  });
});

describe("a feed's sync interval (CAL-6)", () => {
  it("moves a healthy feed's next sync to the new interval after its last attempt", async () => {
    const before = await db.calendarFeed.findUniqueOrThrow({ where: { calendarId } });
    const calendar = await updateCalendar(db, admin, calendarId, { syncIntervalMinutes: 60 });
    expect(calendar.subscription?.intervalMinutes).toBe(60);
    const after = await db.calendarFeed.findUniqueOrThrow({ where: { calendarId } });
    expect(after.failures).toBe(0);
    expect(after.nextSyncAt.getTime() - (before.lastAttemptAt?.getTime() ?? 0)).toBe(60 * 60_000);
  });
});
