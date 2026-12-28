// import-performance.int.test.ts: SPEC Section 12's feed target against a real database and a local HTTP server:
// ten calendar feeds of 250 events each, imported in under 10 seconds, and synced again, changed, in under 10 more.

// Every CI run measures it again on the runner, as the month view's E2E test does for its own target; the numbers are
// printed for docs/perf.md.

import http from "node:http";
import type { AddressInfo } from "node:net";
import { Temporal } from "@app/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getDb } from "../db";
import type { Principal } from "../principal";
import { subscribeCalendar, syncDueFeeds } from "./sync";

const db = getDb();
const SECRET = "0123456789abcdef0123456789abcdef";
const FEEDS = 10;
const EVENTS_PER_FEED = 250;
const TARGET_MS = 10_000;
const now = Temporal.Instant.from("2031-01-02T12:00:00Z");
let server: http.Server;
let base = "";
let admin: Principal;
// Which version of every feed the server answers; a new one changes every title.
let version = 1;

/**
 * A family calendar's year as a provider would export it: timed events in UTC, every tenth weekly for twenty weeks,
 * and every twenty-fifth all day.
 *
 * @param feed - Which feed, for its UIDs.
 * @param edition - The version, in every title.
 * @returns The iCalendar text.
 */
function calendarText(feed: number, edition: number): string {
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Lantern tests//Feed import//EN"];
  for (let event = 0; event < EVENTS_PER_FEED; event += 1) {
    const day = Temporal.PlainDate.from("2031-01-05").add({ days: event });
    const date = day.toString().replaceAll("-", "");
    lines.push("BEGIN:VEVENT", `UID:feed-${String(feed)}-event-${String(event)}@example.com`);
    lines.push(
      "DTSTAMP:20301201T000000Z",
      `SUMMARY:Event ${String(event)}, version ${String(edition)}`,
    );
    if (event % 25 === 0) {
      const next = day.add({ days: 1 }).toString().replaceAll("-", "");
      lines.push(`DTSTART;VALUE=DATE:${date}`, `DTEND;VALUE=DATE:${next}`);
    } else {
      lines.push(`DTSTART:${date}T170000Z`, `DTEND:${date}T180000Z`);
    }
    if (event % 10 === 0) lines.push("RRULE:FREQ=WEEKLY;COUNT=20");
    lines.push("END:VEVENT");
  }
  lines.push("END:VCALENDAR");
  return `${lines.join("\r\n")}\r\n`;
}

beforeAll(async () => {
  server = http.createServer((request, response) => {
    const feed = Number(/^\/feed-(\d+)\.ics$/.exec(request.url ?? "")?.[1] ?? Number.NaN);
    if (Number.isNaN(feed)) {
      response.writeHead(404).end();
      return;
    }
    response
      .writeHead(200, {
        "Content-Type": "text/calendar; charset=utf-8",
        ETag: `"v${String(version)}"`,
      })
      .end(calendarText(feed, version));
  });
  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });
  base = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;
  await db.household.create({ data: { name: "The Riveras", timezone: "Europe/London" } });
  const jo = await db.member.create({ data: { name: "Jo", color: "coral", role: "admin" } });
  admin = { kind: "user", userId: "user-jo", memberId: jo.id, role: "admin" };
});

afterAll(async () => {
  await new Promise((resolve) => {
    server.close(resolve);
  });
  await db.$disconnect();
});

// The server is on 127.0.0.1, a private address: allowlisted here as APP_ALLOW_PRIVATE_FETCH would.
const options = (at: Temporal.Instant) => ({
  now: at,
  secret: SECRET,
  allowPrivateHosts: ["127.0.0.1"],
});

describe("SPEC Section 12: importing ten calendar feeds", () => {
  it("imports ten feeds of 250 events each in under 10 seconds", async () => {
    const started = performance.now();
    for (let feed = 0; feed < FEEDS; feed += 1) {
      await subscribeCalendar(
        db,
        admin,
        { name: `Feed ${String(feed)}`, color: "sky", link: `${base}/feed-${String(feed)}.ics` },
        options(now),
      );
    }
    const took = performance.now() - started;
    console.info(
      `Imported ${String(FEEDS)} feeds of ${String(EVENTS_PER_FEED)} events in ${took.toFixed(0)} ms`,
    );
    expect(await db.event.count({ where: { deletedAt: null } })).toBe(FEEDS * EVENTS_PER_FEED);
    expect(took).toBeLessThan(TARGET_MS);
  }, 60_000);

  it("syncs all ten again, every event changed, in under 10 seconds", async () => {
    version = 2;
    const later = now.add({ hours: 24 });
    const started = performance.now();
    expect(await syncDueFeeds(db, options(later))).toBe(FEEDS);
    const took = performance.now() - started;
    console.info(`Synced ${String(FEEDS)} changed feeds in ${took.toFixed(0)} ms`);
    expect(
      await db.event.count({ where: { deletedAt: null, title: { endsWith: "version 2" } } }),
    ).toBe(FEEDS * EVENTS_PER_FEED);
    expect(took).toBeLessThan(TARGET_MS);
  }, 60_000);
});
