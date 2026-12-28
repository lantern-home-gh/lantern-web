// write.int.test.ts: POST, PATCH, and DELETE /api/v1/calendars: admins only; a new calendar lands last; rename,
// recolour, default members, hiding (its events leave the occurrences), and reordering by position.

// Deleting takes the events with it; the last local calendar can't be deleted; an unknown member is refused.

process.env.APP_BASE_URL = "http://localhost:3000";
process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";

import { createEvent, getDb, listOccurrences } from "@app/core";
import { Temporal, calendarSchema, calendarsResponseSchema } from "@app/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { GET, POST } from "./route";
import { DELETE, PATCH } from "./[id]/route";
import { call, seedCalendar, type EventSeed } from "../events/test-support";

vi.mock("@/server/principal", () => import("../events/test-support"));

const db = getDb();
let seed: EventSeed;
let clubs: string;

beforeAll(async () => {
  seed = await seedCalendar();
});

afterAll(async () => {
  await seed.listener.stop();
  await db.$disconnect();
});

/**
 * The calendars' names in order, as GET shows them.
 *
 * @returns The names.
 */
async function names(): Promise<string[]> {
  const response = await call(GET, "GET", "/api/v1/calendars", { principal: seed.admin });
  return calendarsResponseSchema
    .parse(await response.json())
    .map((calendar) => `${calendar.name}${calendar.visible ? "" : " (hidden)"}`);
}

/**
 * The titles of the occurrences in August 2031.
 *
 * @returns The titles.
 */
async function augustTitles(): Promise<string[]> {
  const rows = await listOccurrences(db, seed.admin, {
    start: Temporal.Instant.from("2031-08-01T00:00:00Z"),
    end: Temporal.Instant.from("2031-09-01T00:00:00Z"),
  });
  return rows.map((row) => `${row.title}:${row.color}`);
}

describe("POST /api/v1/calendars", () => {
  it("refuses everyone but an admin", async () => {
    for (const principal of [seed.adult, seed.child, seed.contributor, seed.display]) {
      const response = await call(POST, "POST", "/api/v1/calendars", {
        principal,
        body: { name: "Clubs", color: "lavender" },
      });
      expect(response.status).toBe(403);
    }
    expect(
      (await call(POST, "POST", "/api/v1/calendars", { body: { name: "x", color: "sky" } })).status,
    ).toBe(401);
  });

  it("adds a calendar last, with its default members, and refuses an unknown member", async () => {
    const unknown = await call(POST, "POST", "/api/v1/calendars", {
      principal: seed.admin,
      body: {
        name: "Clubs",
        color: "lavender",
        defaultMemberIds: ["00000000-0000-7000-8000-000000000000"],
      },
    });
    expect(unknown.status).toBe(422);

    const response = await call(POST, "POST", "/api/v1/calendars", {
      principal: seed.admin,
      body: { name: "Clubs", color: "lavender", defaultMemberIds: [seed.ids.child] },
    });
    expect(response.status).toBe(201);
    const calendar = calendarSchema.parse(await response.json());
    expect(calendar).toMatchObject({
      name: "Clubs",
      color: "lavender",
      visible: true,
      sortOrder: 1,
      defaultMemberIds: [seed.ids.child],
    });
    clubs = calendar.id;
    expect(await names()).toEqual(["Family", "Clubs"]);
  });
});

describe("PATCH /api/v1/calendars/:id", () => {
  it("renames, recolours, changes the default members, and hides", async () => {
    await createEvent(db, seed.admin, {
      title: "Judo",
      calendarId: clubs,
      when: {
        allDay: false,
        start: Temporal.Instant.from("2031-08-05T10:00:00Z"),
        end: Temporal.Instant.from("2031-08-05T11:00:00Z"),
        tzid: "UTC",
      },
    });
    // The event takes the calendar's default member's colour (the child is "sky").
    expect(await augustTitles()).toEqual(["Judo:sky"]);

    const response = await call(PATCH, "PATCH", `/api/v1/calendars/${clubs}`, {
      principal: seed.admin,
      params: { id: clubs },
      body: { name: "Kids' clubs", color: "sunflower", defaultMemberIds: [] },
    });
    expect(response.status).toBe(200);
    expect(calendarSchema.parse(await response.json())).toMatchObject({
      name: "Kids' clubs",
      color: "sunflower",
      defaultMemberIds: [],
    });
    // No default member now: the calendar's own colour.
    expect(await augustTitles()).toEqual(["Judo:sunflower"]);

    const hidden = await call(PATCH, "PATCH", `/api/v1/calendars/${clubs}`, {
      principal: seed.admin,
      params: { id: clubs },
      body: { visible: false },
    });
    expect(hidden.status).toBe(200);
    expect(await augustTitles()).toEqual([]);
    expect(await names()).toEqual(["Family", "Kids' clubs (hidden)"]);
    expect(
      (
        await call(PATCH, "PATCH", `/api/v1/calendars/${clubs}`, {
          principal: seed.admin,
          params: { id: clubs },
          body: { visible: true },
        })
      ).status,
    ).toBe(200);
  });

  it("moves a calendar to a position and renumbers the rest", async () => {
    const third = await call(POST, "POST", "/api/v1/calendars", {
      principal: seed.admin,
      body: { name: "Work", color: "slate" },
    });
    expect(third.status).toBe(201);
    const response = await call(PATCH, "PATCH", `/api/v1/calendars/${clubs}`, {
      principal: seed.admin,
      params: { id: clubs },
      body: { sortOrder: 0 },
    });
    expect(response.status).toBe(200);
    expect(await names()).toEqual(["Kids' clubs", "Family", "Work"]);
    const rows = await db.calendar.findMany({
      where: { deletedAt: null },
      orderBy: { sortOrder: "asc" },
    });
    expect(rows.map((row) => row.sortOrder)).toEqual([0, 1, 2]);

    const far = await call(PATCH, "PATCH", `/api/v1/calendars/${clubs}`, {
      principal: seed.admin,
      params: { id: clubs },
      body: { sortOrder: 99 },
    });
    expect(far.status).toBe(200);
    expect(await names()).toEqual(["Family", "Work", "Kids' clubs"]);
  });

  it("refuses non-admins and unknown calendars", async () => {
    const adult = await call(PATCH, "PATCH", `/api/v1/calendars/${clubs}`, {
      principal: seed.adult,
      params: { id: clubs },
      body: { name: "Mine" },
    });
    expect(adult.status).toBe(403);
    const missing = "00000000-0000-7000-8000-000000000001";
    const unknown = await call(PATCH, "PATCH", `/api/v1/calendars/${missing}`, {
      principal: seed.admin,
      params: { id: missing },
      body: { name: "x" },
    });
    expect(unknown.status).toBe(404);
  });
});

describe("DELETE /api/v1/calendars/:id", () => {
  it("deletes a calendar with its events, but never the last one", async () => {
    const adult = await call(DELETE, "DELETE", `/api/v1/calendars/${clubs}`, {
      principal: seed.adult,
      params: { id: clubs },
    });
    expect(adult.status).toBe(403);

    const response = await call(DELETE, "DELETE", `/api/v1/calendars/${clubs}`, {
      principal: seed.admin,
      params: { id: clubs },
    });
    expect(response.status).toBe(204);
    expect(await augustTitles()).toEqual([]);
    expect(await db.event.count({ where: { calendarId: clubs, deletedAt: null } })).toBe(0);
    expect(await names()).toEqual(["Family", "Work"]);

    const work = (await db.calendar.findFirstOrThrow({ where: { name: "Work" } })).id;
    expect(
      (
        await call(DELETE, "DELETE", `/api/v1/calendars/${work}`, {
          principal: seed.admin,
          params: { id: work },
        })
      ).status,
    ).toBe(204);
    const family = (await db.calendar.findFirstOrThrow({ where: { name: "Family" } })).id;
    const last = await call(DELETE, "DELETE", `/api/v1/calendars/${family}`, {
      principal: seed.admin,
      params: { id: family },
    });
    expect(last.status).toBe(409);
    expect(((await last.json()) as { code: string }).code).toBe("last_calendar");
  });
});
