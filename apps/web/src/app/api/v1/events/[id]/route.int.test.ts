// route.int.test.ts: /api/v1/events/:id answers 401 and 403 like the collection; GET returns the row or 404.

// PATCH changes fields, bumps the sequence, returns members to the calendar's defaults, refuses a bad shape, and
// publishes a notice; DELETE soft-deletes the series and its overrides, after which everything answers 404.

process.env.APP_BASE_URL = "http://localhost:3000";
process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";

import { createEvent, getDb } from "@app/core";
import { Temporal, eventSchema } from "@app/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { DELETE, GET, PATCH } from "./route";
import { noticeNumber, call, seedCalendar, type EventSeed } from "../test-support";

vi.mock("@/server/principal", () => import("../test-support"));

let seed: EventSeed;
let seriesId = "";
let overrideId = "";

beforeAll(async () => {
  seed = await seedCalendar();
  const db = getDb();
  const series = await createEvent(db, seed.admin, {
    title: "Swim",
    when: {
      allDay: false,
      start: Temporal.Instant.from("2026-09-02T17:00:00Z"),
      end: Temporal.Instant.from("2026-09-02T18:00:00Z"),
      tzid: "Europe/London",
    },
    rrule: "FREQ=WEEKLY",
    memberIds: [seed.ids.child],
  });
  seriesId = series.id;
  // An override row of the series, as #55 will create them, to see it go with the master.
  const override = await db.event.create({
    data: {
      calendarId: seed.calendarId,
      uid: `${seriesId}@lantern`,
      recurrenceId: "2026-09-09T17:00:00Z",
      title: "Swim (moved)",
      allDay: false,
      startAt: new Date("2026-09-10T17:00:00Z"),
      endAt: new Date("2026-09-10T18:00:00Z"),
      tzid: "Europe/London",
      spanStart: new Date("2026-09-10T17:00:00Z"),
      spanEnd: new Date("2026-09-10T18:00:00Z"),
    },
  });
  overrideId = override.id;
  await noticeNumber(seed, 1);
});

afterAll(async () => {
  await seed.listener.stop();
  await getDb().$disconnect();
});

describe("GET /api/v1/events/:id", () => {
  it("answers 401 without credentials, the row for a member, and 404 for an unknown id", async () => {
    expect(
      (await call(GET, "GET", `/api/v1/events/${seriesId}`, { params: { id: seriesId } })).status,
    ).toBe(401);
    const response = await call(GET, "GET", `/api/v1/events/${seriesId}`, {
      principal: seed.child,
      params: { id: seriesId },
    });
    expect(response.status).toBe(200);
    expect(eventSchema.parse(await response.json())).toMatchObject({
      id: seriesId,
      title: "Swim",
      membersManual: true,
      memberIds: [seed.ids.child],
    });
    const missing = "0199e100-0000-7000-8000-0000000000ff";
    const notFound = await call(GET, "GET", `/api/v1/events/${missing}`, {
      principal: seed.child,
      params: { id: missing },
    });
    expect(notFound.status).toBe(404);
  });
});

describe("PATCH /api/v1/events/:id", () => {
  it("answers 403 for a child and a contributor", async () => {
    for (const principal of [seed.child, seed.contributor]) {
      const response = await call(PATCH, "PATCH", `/api/v1/events/${seriesId}`, {
        principal,
        params: { id: seriesId },
        body: { title: "Nope" },
      });
      expect(response.status).toBe(403);
    }
  });

  it("changes the title and the members, bumps the sequence, and publishes a notice", async () => {
    const response = await call(PATCH, "PATCH", `/api/v1/events/${seriesId}?scope=all`, {
      principal: seed.adult,
      params: { id: seriesId },
      body: { title: "Swimming", memberIds: null },
    });
    expect(response.status).toBe(200);
    expect(eventSchema.parse(await response.json())).toMatchObject({
      title: "Swimming",
      sequence: 1,
      membersManual: false,
      memberIds: [],
      rrule: "FREQ=WEEKLY",
    });
    expect(await noticeNumber(seed, 2)).toEqual({ entities: ["event"], ids: [seriesId] });
  });

  it("refuses an end before the start and an unknown scope", async () => {
    const bad = await call(PATCH, "PATCH", `/api/v1/events/${seriesId}`, {
      principal: seed.adult,
      params: { id: seriesId },
      body: {
        when: {
          allDay: false,
          start: "2026-09-02T17:00:00Z",
          end: "2026-09-02T17:00:00Z",
          tzid: "Europe/London",
        },
      },
    });
    expect(bad.status).toBe(422);
    const scope = await call(PATCH, "PATCH", `/api/v1/events/${seriesId}?scope=this`, {
      principal: seed.adult,
      params: { id: seriesId },
      body: { title: "x" },
    });
    expect(scope.status).toBe(400);
  });
});

describe("DELETE /api/v1/events/:id", () => {
  // A display's no-PIN toggle let it delete events too, though MEM-1 says a display deletes nothing without a PIN (#1353).
  it("answers 403 for a child and a display without a PIN, then an elevated display soft-deletes the series with its override and publishes a notice", async () => {
    const forbidden = await call(DELETE, "DELETE", `/api/v1/events/${seriesId}`, {
      principal: seed.child,
      params: { id: seriesId },
    });
    expect(forbidden.status).toBe(403);
    const noPin = await call(DELETE, "DELETE", `/api/v1/events/${seriesId}`, {
      principal: seed.display,
      params: { id: seriesId },
    });
    expect(noPin.status).toBe(403);
    expect(await noPin.json()).toMatchObject({ code: "pin_required" });

    const response = await call(DELETE, "DELETE", `/api/v1/events/${seriesId}`, {
      principal: {
        kind: "device-elevated",
        deviceId: "0190f3a0-0000-7000-8000-0000000000d1",
        memberId: seed.ids.adult,
        role: "adult",
      },
      params: { id: seriesId },
    });
    expect(response.status).toBe(204);
    expect(await noticeNumber(seed, 3)).toEqual({ entities: ["event"], ids: [seriesId] });

    for (const id of [seriesId, overrideId]) {
      const gone = await call(GET, "GET", `/api/v1/events/${id}`, {
        principal: seed.admin,
        params: { id },
      });
      expect(gone.status).toBe(404);
    }
    const rows = await getDb().event.findMany({ where: { uid: `${seriesId}@lantern` } });
    expect(rows.map((row) => row.deletedAt !== null)).toEqual([true, true]);

    const again = await call(DELETE, "DELETE", `/api/v1/events/${seriesId}`, {
      principal: seed.admin,
      params: { id: seriesId },
    });
    expect(again.status).toBe(404);
  });
});
