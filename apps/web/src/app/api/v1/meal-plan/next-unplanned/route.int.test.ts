// route.int.test.ts: GET /meal-plan/next-unplanned: the next week still to plan, by the household's week start, leaving
// out hidden slots, for every role but the contributor and for a display.

// MEAL-9 (#1918). The weeks are worked out from today on the household's clock, as the route does, so the test plants
// its meals relative to this week rather than faking the clock.

process.env.APP_BASE_URL = "http://localhost:3000";
process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";

import { DEFAULT_MEAL_SLOTS, getDb } from "@app/core";
import { nextUnplannedWeekSchema, nowInstant, startOfWeek, Temporal } from "@app/shared";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { call, seedCalendar, type EventSeed } from "../../events/test-support";
import { GET } from "./route";

vi.mock("@/server/principal", () => import("../../events/test-support"));

const db = getDb();
let seed: EventSeed;
let dinner = "";
let hiddenSlot = "";

/**
 * This week's first day, by the household's week start and clock, as the route works it out.
 *
 * @returns The day.
 */
async function thisWeek(): Promise<Temporal.PlainDate> {
  const household = await db.household.findFirstOrThrow({
    select: { weekStart: true, timezone: true },
  });
  return startOfWeek(
    nowInstant().toZonedDateTimeISO(household.timezone).toPlainDate(),
    household.weekStart,
  );
}

/**
 * Plants a free-text meal on a day.
 *
 * @param date - The day.
 * @param slotId - The slot; dinner unless given.
 */
async function plan(date: Temporal.PlainDate, slotId = dinner) {
  await db.mealEntry.create({
    data: { date: new Date(`${date.toString()}T00:00:00Z`), slotId, freeText: "Tacos" },
  });
}

/**
 * The week the route answers.
 *
 * @returns Its first day, as YYYY-MM-DD.
 */
async function answer(): Promise<string> {
  const response = await call(GET, "GET", "/api/v1/meal-plan/next-unplanned", {
    principal: seed.adult,
  });
  expect(response.status).toBe(200);
  return nextUnplannedWeekSchema.parse(await response.json()).week.toString();
}

beforeAll(async () => {
  seed = await seedCalendar();
  await db.mealSlot.createMany({ data: DEFAULT_MEAL_SLOTS.map((slot) => ({ ...slot })) });
  dinner = (await db.mealSlot.findFirstOrThrow({ where: { kind: "dinner" } })).id;
  const lunch = await db.mealSlot.findFirstOrThrow({ where: { kind: "lunch" } });
  await db.mealSlot.update({ where: { id: lunch.id }, data: { visible: false } });
  hiddenSlot = lunch.id;
});

beforeEach(async () => {
  await db.mealEntry.deleteMany();
  await db.household.updateMany({ data: { weekStart: 1 } });
});

afterAll(async () => {
  await seed.listener.stop();
  await db.$disconnect();
});

describe("/api/v1/meal-plan/next-unplanned", () => {
  it("MEAL-9: is next week while nothing is planned, and skips this week's meals", async () => {
    const week = await thisWeek();
    await plan(week);
    expect(await answer()).toBe(week.add({ days: 7 }).toString());
  });

  it("MEAL-9: is the first week after this one with nothing planned", async () => {
    const week = await thisWeek();
    await plan(week.add({ days: 7 }));
    await plan(week.add({ days: 15 }));
    expect(await answer()).toBe(week.add({ days: 21 }).toString());
  });

  it("MEAL-9: counts a week whose only meals are in a hidden slot as unplanned", async () => {
    const week = await thisWeek();
    await plan(week.add({ days: 8 }), hiddenSlot);
    expect(await answer()).toBe(week.add({ days: 7 }).toString());
  });

  it("MEAL-9: is the week after the eight it looks at when every one is planned", async () => {
    const week = await thisWeek();
    for (let ahead = 1; ahead <= 8; ahead += 1) await plan(week.add({ days: 7 * ahead + 2 }));
    expect(await answer()).toBe(week.add({ days: 7 * 9 }).toString());
  });

  it("MEAL-9: cuts the weeks by the household's week start", async () => {
    await db.household.updateMany({ data: { weekStart: 7 } });
    const week = await thisWeek();
    expect(week.dayOfWeek).toBe(7);
    await plan(week.add({ days: 7 }));
    expect(await answer()).toBe(week.add({ days: 14 }).toString());
  });

  it("MEAL-9: answers every role but the contributor, and a display; 401 without credentials", async () => {
    expect((await call(GET, "GET", "/api/v1/meal-plan/next-unplanned")).status).toBe(401);
    for (const principal of [seed.admin, seed.adult, seed.child, seed.display]) {
      expect(
        (await call(GET, "GET", "/api/v1/meal-plan/next-unplanned", { principal })).status,
      ).toBe(200);
    }
    expect(
      (
        await call(GET, "GET", "/api/v1/meal-plan/next-unplanned", {
          principal: seed.contributor,
        })
      ).status,
    ).toBe(403);
  });
});
