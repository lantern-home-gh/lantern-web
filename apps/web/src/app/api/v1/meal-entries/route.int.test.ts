// route.int.test.ts: the meal planner's API: GET /meal-plan and POST, PATCH, DELETE /meal-entries.

// 401 without credentials; every role and a display read a week; an admin, an adult, and an elevated display write,
// while a child, a display without a PIN, and the contributor can't; a recipe or free text, never both or neither;
// every 422 code; replays and reused ids; weeks cut on Monday and on Sunday, across a DST change; a deleted recipe
// flagged; double deletes; the hidden-slot rule; and notices.

process.env.APP_BASE_URL = "http://localhost:3000";
process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";

import { DEFAULT_MEAL_SLOTS, getDb, type Principal } from "@app/core";
import { mealEntrySchema, mealWeekSchema, type MealEntry } from "@app/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { call, seedCalendar, type EventSeed } from "../events/test-support";
import { GET } from "../meal-plan/route";
import { DELETE, PATCH } from "./[id]/route";
import { POST } from "./route";

vi.mock("@/server/principal", () => import("../events/test-support"));

let seed: EventSeed;
let elevated: Principal;
let dinner = "";
let breakfast = "";
let recipeId = "";

beforeAll(async () => {
  seed = await seedCalendar();
  elevated = {
    kind: "device-elevated",
    deviceId: "display-1",
    memberId: seed.ids.adult,
    role: "adult",
  };
  const db = getDb();
  await db.mealSlot.createMany({ data: DEFAULT_MEAL_SLOTS.map((slot) => ({ ...slot })) });
  dinner = (await db.mealSlot.findFirstOrThrow({ where: { kind: "dinner" } })).id;
  breakfast = (await db.mealSlot.findFirstOrThrow({ where: { kind: "breakfast" } })).id;
  recipeId = (await db.recipe.create({ data: { title: "Soup", servings: 4 } })).id;
});

afterAll(async () => {
  await seed.listener.stop();
  await getDb().$disconnect();
});

const post = (body: unknown, principal: Principal = seed.adult) =>
  call(POST, "POST", "/api/v1/meal-entries", { principal, body });
const patch = (id: string, body: unknown, principal: Principal = seed.adult) =>
  call(PATCH, "PATCH", `/api/v1/meal-entries/${id}`, { principal, body, params: { id } });
const remove = (id: string, principal: Principal = seed.adult) =>
  call(DELETE, "DELETE", `/api/v1/meal-entries/${id}`, { principal, params: { id } });

/**
 * A week as the planner reads it.
 *
 * @param day - Any day of the week.
 * @param principal - Who reads it.
 * @returns The week.
 */
async function week(day: string, principal: Principal = seed.child) {
  const response = await call(GET, "GET", `/api/v1/meal-plan?week=${day}`, { principal });
  expect(response.status).toBe(200);
  return mealWeekSchema.parse(await response.json());
}

/**
 * Adds an entry and reads it.
 *
 * @param body - The entry.
 * @returns It.
 */
async function added(body: Record<string, unknown>): Promise<MealEntry> {
  const response = await post({ slotId: dinner, ...body });
  expect(response.status, await response.clone().text()).toBe(201);
  return mealEntrySchema.parse(await response.json());
}

const setWeekStart = (weekStart: number) => getDb().household.updateMany({ data: { weekStart } });

describe("the meal planner's API", () => {
  it("answers 401 without credentials, and lets every role but the contributor, and a display, read a week", async () => {
    expect((await call(GET, "GET", "/api/v1/meal-plan?week=2031-03-12")).status).toBe(401);
    for (const principal of [seed.admin, seed.adult, seed.child, seed.display]) {
      expect(
        (await call(GET, "GET", "/api/v1/meal-plan?week=2031-03-12", { principal })).status,
      ).toBe(200);
    }
    // The contributor reads only what Photos needs (APP-5).
    expect(
      (await call(GET, "GET", "/api/v1/meal-plan?week=2031-03-12", { principal: seed.contributor }))
        .status,
    ).toBe(403);
    expect(
      (await call(GET, "GET", "/api/v1/meal-plan?week=soon", { principal: seed.adult })).status,
    ).toBe(400);
  });

  it("MEAL-2: adds meals for an admin, an adult, and an elevated display, a recipe or free text", async () => {
    for (const principal of [seed.admin, seed.adult, elevated]) {
      const response = await post(
        { date: "2031-03-12", slotId: dinner, freeText: "Pasta" },
        principal,
      );
      expect(response.status).toBe(201);
    }
    const entry = await added({
      date: "2031-03-12",
      recipeId,
      notes: "Double it",
      memberIds: [seed.ids.child],
    });
    expect(entry).toMatchObject({
      recipe: { id: recipeId, title: "Soup", photo: null, deleted: false },
      freeText: null,
      notes: "Double it",
      memberIds: [seed.ids.child],
    });
  });

  it("refuses a child, a display without a PIN, and the contributor", async () => {
    const body = { date: "2031-03-12", slotId: dinner, freeText: "Toast" };
    expect(await (await post(body, seed.child)).json()).toMatchObject({
      status: 403,
      code: "forbidden",
    });
    expect(await (await post(body, seed.display)).json()).toMatchObject({ code: "pin_required" });
    expect((await post(body, seed.contributor)).status).toBe(403);
  });

  it("answers 400 for both or neither of a recipe and free text", async () => {
    expect(
      (await post({ date: "2031-03-12", slotId: dinner, recipeId, freeText: "Both" })).status,
    ).toBe(400);
    expect((await post({ date: "2031-03-12", slotId: dinner })).status).toBe(400);
  });

  it("answers each 422 code", async () => {
    const hidden = await getDb().mealSlot.create({
      data: { kind: "other", name: "Supper", color: "rose", sortOrder: 9, visible: false },
    });
    const deletedRecipe = await getDb().recipe.create({
      data: { title: "Gone", servings: 2, deletedAt: new Date() },
    });
    const unknown = "0190f3a0-0000-7000-8000-000000000000";
    const code = async (body: Record<string, unknown>) =>
      (
        (await (
          await post({ date: "2031-03-12", slotId: dinner, freeText: "x", ...body })
        ).json()) as { code: string }
      ).code;
    expect(await code({ slotId: unknown })).toBe("unknown_slot");
    expect(await code({ slotId: hidden.id })).toBe("unknown_slot");
    expect(await code({ freeText: undefined, recipeId: unknown })).toBe("unknown_recipe");
    expect(await code({ freeText: undefined, recipeId: deletedRecipe.id })).toBe("unknown_recipe");
    expect(await code({ memberIds: [unknown] })).toBe("unknown_member");
  });

  it("answers a replayed create with 200, and a deleted entry's id with 409", async () => {
    const id = "0190f3a0-0000-7000-8000-0000000000e1";
    const first = await post({ id, date: "2031-03-13", slotId: dinner, freeText: "Curry" });
    expect(first.status).toBe(201);
    const replay = await post({ id, date: "2031-03-13", slotId: dinner, freeText: "Curry" });
    expect(replay.status).toBe(200);
    expect(mealEntrySchema.parse(await replay.json()).freeText).toBe("Curry");
    expect((await remove(id)).status).toBe(204);
    expect(
      await (await post({ id, date: "2031-03-13", slotId: dinner, freeText: "Curry" })).json(),
    ).toMatchObject({
      status: 409,
      code: "exists",
    });
  });

  it("MEAL-2: cuts weeks on the household's week start, Monday or Sunday, across a DST change", async () => {
    // London changes clock on Sunday 30 March 2031; dates are plain days, so nothing shifts.
    for (const date of ["2031-03-29", "2031-03-30", "2031-03-31"]) {
      await added({ date, freeText: `On ${date}` });
    }
    await setWeekStart(1);
    const monday = await week("2031-03-30");
    expect(monday.start.toString()).toBe("2031-03-24");
    expect(monday.days.map(String)).toEqual([
      "2031-03-24",
      "2031-03-25",
      "2031-03-26",
      "2031-03-27",
      "2031-03-28",
      "2031-03-29",
      "2031-03-30",
    ]);
    expect(monday.entries.map((entry) => entry.freeText)).toEqual([
      "On 2031-03-29",
      "On 2031-03-30",
    ]);
    await setWeekStart(0);
    const sunday = await week("2031-03-30");
    expect(sunday.start.toString()).toBe("2031-03-30");
    expect(sunday.entries.map((entry) => entry.freeText)).toEqual([
      "On 2031-03-30",
      "On 2031-03-31",
    ]);
  });

  it("orders a day by slot, then by when each was added, several to a cell", async () => {
    const late = await added({ date: "2031-04-08", freeText: "Second dinner" });
    await added({ date: "2031-04-08", slotId: breakfast, freeText: "Porridge" });
    await added({ date: "2031-04-08", freeText: "Third dinner" });
    expect(late.freeText).toBe("Second dinner");
    const day = (await week("2031-04-08")).entries.filter(
      (entry) => entry.date.toString() === "2031-04-08",
    );
    expect(day.map((entry) => entry.freeText)).toEqual([
      "Porridge",
      "Second dinner",
      "Third dinner",
    ]);
  });

  it("MEAL-2: changes, moves, and switches an entry, and flags a recipe deleted since", async () => {
    const entry = await added({ date: "2031-04-15", freeText: "Fish" });
    const moved = mealEntrySchema.parse(
      await (await patch(entry.id, { date: "2031-04-16", slotId: breakfast })).json(),
    );
    expect([moved.date.toString(), moved.slotId]).toEqual(["2031-04-16", breakfast]);
    const switched = mealEntrySchema.parse(
      await (await patch(entry.id, { recipeId, memberIds: [seed.ids.adult] })).json(),
    );
    expect(switched).toMatchObject({
      freeText: null,
      recipe: { id: recipeId },
      memberIds: [seed.ids.adult],
    });
    expect((await patch(entry.id, { recipeId, freeText: "Both" })).status).toBe(400);
    await getDb().recipe.update({ where: { id: recipeId }, data: { deletedAt: new Date() } });
    const flagged = (await week("2031-04-16")).entries.find((row) => row.id === entry.id);
    expect(flagged?.recipe).toMatchObject({ title: "Soup", deleted: true });
    await getDb().recipe.update({ where: { id: recipeId }, data: { deletedAt: null } });
  });

  // An entry naming a member deactivated since refused every change of who it's for, since the picker can't take them
  // off and each change sends the whole set (#1361).
  it("MEAL-2: changes who a meal is for while it names a member deactivated since", async () => {
    const gone = await getDb().member.create({
      data: { name: "Gone", color: "sky", role: "child" },
    });
    const entry = await added({ date: "2031-04-16", freeText: "Pie", memberIds: [gone.id] });
    await getDb().member.update({ where: { id: gone.id }, data: { active: false } });
    const changed = await patch(entry.id, { memberIds: [gone.id, seed.ids.adult] });
    expect(changed.status).toBe(200);
    expect(mealEntrySchema.parse(await changed.json()).memberIds.sort()).toEqual(
      [gone.id, seed.ids.adult].sort(),
    );
    // Adding someone who isn't active is still refused.
    const away = await getDb().member.create({
      data: { name: "Away", color: "lime", role: "child", active: false },
    });
    const refused = await patch(entry.id, { memberIds: [seed.ids.adult, away.id] });
    expect(refused.status).toBe(422);
  });

  it("deletes softly and twice with 204, then answers 404 to a change; refuses a child", async () => {
    const entry = await added({ date: "2031-04-22", freeText: "Stew" });
    expect((await remove(entry.id, seed.child)).status).toBe(403);
    expect((await remove(entry.id)).status).toBe(204);
    expect((await remove(entry.id)).status).toBe(204);
    expect((await patch(entry.id, { notes: "x" })).status).toBe(404);
    expect((await remove("0190f3a0-0000-7000-8000-00000000dead")).status).toBe(404);
    expect((await week("2031-04-22")).entries.some((row) => row.id === entry.id)).toBe(false);
  });

  it("MEAL-1: leaves a hidden slot's entries out of the week and brings them back when it is shown", async () => {
    const entry = await added({ date: "2031-05-06", slotId: breakfast, freeText: "Eggs" });
    await getDb().mealSlot.update({ where: { id: breakfast }, data: { visible: false } });
    expect((await week("2031-05-06")).entries.some((row) => row.id === entry.id)).toBe(false);
    // Nothing new goes into a hidden slot, by create or by move.
    expect(
      await (await post({ date: "2031-05-06", slotId: breakfast, freeText: "x" })).json(),
    ).toMatchObject({ code: "unknown_slot" });
    const other = await added({ date: "2031-05-06", freeText: "Dinner" });
    expect(await (await patch(other.id, { slotId: breakfast })).json()).toMatchObject({
      code: "unknown_slot",
    });
    await getDb().mealSlot.update({ where: { id: breakfast }, data: { visible: true } });
    expect((await week("2031-05-06")).entries.some((row) => row.id === entry.id)).toBe(true);
  });

  it("announces each write", async () => {
    const entry = await added({ date: "2031-05-13", freeText: "Announced" });
    await patch(entry.id, { notes: "Noted" });
    await remove(entry.id);
    await vi.waitFor(() => {
      expect(
        seed.notices.filter(
          (notice) => notice.entities.includes("meal_entry") && notice.ids?.includes(entry.id),
        ),
      ).toHaveLength(3);
    });
  });
});
