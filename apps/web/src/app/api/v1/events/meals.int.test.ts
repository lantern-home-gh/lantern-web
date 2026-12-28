// meals.int.test.ts: planned meals through the API: each is an all-day occurrence on the Meals calendar only while that
// calendar is shown, in its slot's colour and with its members.

// It follows the member filter; a meal in a hidden slot isn't one until the slot is shown again; the calendar refuses
// every change but `visible` and can't be deleted; and calendar feeds never carry meals.

process.env.APP_BASE_URL = "http://localhost:3000";
process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";

import { MEALS_CALENDAR_NAME, getDb, renderFeed } from "@app/core";
import { Temporal, occurrencesResponseSchema } from "@app/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { GET } from "./route";
import { DELETE, PATCH } from "../calendars/[id]/route";
import { call, seedCalendar, type EventSeed } from "./test-support";

vi.mock("@/server/principal", () => import("./test-support"));

const db = getDb();
const WEEK = "start=2031-03-10T00:00:00Z&end=2031-03-17T00:00:00Z";
let seed: EventSeed;
let meals: string;
let dinner: string;

beforeAll(async () => {
  seed = await seedCalendar();
  meals = (
    await db.calendar.create({
      data: { kind: "meals", name: MEALS_CALENDAR_NAME, color: "tangerine", visible: false },
    })
  ).id;
  dinner = (await db.mealSlot.create({ data: { kind: "dinner", color: "lime", sortOrder: 2 } })).id;
  await db.mealEntry.create({
    data: {
      date: new Date("2031-03-12T00:00:00Z"),
      slotId: dinner,
      freeText: "Tacos",
      members: { create: [{ memberId: seed.ids.child }] },
    },
  });
});

afterAll(async () => {
  await seed.listener.stop();
  await db.$disconnect();
});

/**
 * The week's meal occurrences, as `title:startDate:slotKind`.
 *
 * @param members - The member filter, if any.
 * @returns The occurrences.
 */
async function week(members?: string): Promise<string[]> {
  const response = await call(
    GET,
    "GET",
    `/api/v1/events?${WEEK}${members === undefined ? "" : `&members=${members}`}`,
    { principal: seed.adult },
  );
  expect(response.status).toBe(200);
  return occurrencesResponseSchema
    .parse(await response.json())
    .filter((o) => o.source === "meal")
    .map(
      (o) =>
        `${o.title}:${o.when.allDay ? o.when.startDate.toString() : "?"}:${o.meal?.slotKind ?? "?"}`,
    );
}

/**
 * Shows or hides the Meals calendar as an admin would.
 *
 * @param visible - Whether it shows.
 */
async function setVisible(visible: boolean): Promise<void> {
  const response = await call(PATCH, "PATCH", `/api/v1/calendars/${meals}`, {
    principal: seed.admin,
    params: { id: meals },
    body: { visible },
  });
  expect(response.status).toBe(200);
}

describe("MEAL-5: meals through /api/v1/events", () => {
  it("shows a meal only while the Meals calendar is shown, in its slot's colour and with its members", async () => {
    expect(await week()).toEqual([]);
    await setVisible(true);
    expect(await week()).toEqual(["Tacos:2031-03-12:dinner"]);
    const tacos = occurrencesResponseSchema
      .parse(
        await (
          await call(GET, "GET", `/api/v1/events?${WEEK}`, { principal: seed.display })
        ).json(),
      )
      .find((o) => o.source === "meal");
    expect(tacos).toMatchObject({
      calendarId: meals,
      color: "lime",
      memberIds: [seed.ids.child],
      meal: { slotKind: "dinner", slotName: null },
    });
    expect(await week(seed.ids.adult)).toEqual([]);
    expect(await week(seed.ids.child)).toEqual(["Tacos:2031-03-12:dinner"]);
  });

  // #234's rule: a hidden slot keeps its meals, which come back with it.
  it("MEAL-1: leaves out a hidden slot's meals until the slot is shown again", async () => {
    await db.mealSlot.update({ where: { id: dinner }, data: { visible: false } });
    expect(await week()).toEqual([]);
    await db.mealSlot.update({ where: { id: dinner }, data: { visible: true } });
    expect(await week()).toEqual(["Tacos:2031-03-12:dinner"]);
  });

  it("lets an admin only show or hide the Meals calendar, and never delete it", async () => {
    const renamed = await call(PATCH, "PATCH", `/api/v1/calendars/${meals}`, {
      principal: seed.admin,
      params: { id: meals },
      body: { name: "Dinners" },
    });
    expect(renamed.status).toBe(422);
    expect(((await renamed.json()) as { code: string }).code).toBe("read_only_calendar");
    const deleted = await call(DELETE, "DELETE", `/api/v1/calendars/${meals}`, {
      principal: seed.admin,
      params: { id: meals },
    });
    expect(deleted.status).toBe(404);
  });

  // Feeds carry what other calendar apps should show; the plan stays Lantern's.
  it("never puts meals in a calendar feed", async () => {
    const feed = await renderFeed(
      db,
      { name: "Does", memberIds: null, includeImported: false, includeNotes: false },
      { now: Temporal.Instant.from("2031-03-11T12:00:00Z") },
    );
    expect(feed).toContain("BEGIN:VCALENDAR");
    expect(feed).not.toContain("Tacos");
  });
});
