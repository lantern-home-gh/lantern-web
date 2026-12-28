// route.int.test.ts: template weeks and Repeat last week: 401 without credentials; 403 for a child, a display without a
// PIN, and the contributor; a template keeps a week's shown meals and never a hidden slot's.

// Applying skips duplicates, slots gone or hidden since, and deleted recipes, and reports them; repeating twice adds
// one copy and never a hidden slot's meals; 404 for unknown templates; notices and audit rows.

process.env.APP_BASE_URL = "http://localhost:3000";
process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";

import { DEFAULT_MEAL_SLOTS, getDb, type Principal } from "@app/core";
import {
  copyResultSchema,
  mealTemplateSchema,
  mealWeekSchema,
  mealTemplatesResponseSchema,
} from "@app/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { call, seedCalendar, type EventSeed } from "../events/test-support";
import { POST as REPEAT } from "../meal-plan/repeat/route";
import { GET as WEEK } from "../meal-plan/route";
import { POST as APPLY } from "./[id]/apply/route";
import { DELETE, PATCH } from "./[id]/route";
import { GET, POST } from "./route";

vi.mock("@/server/principal", () => import("../events/test-support"));

let seed: EventSeed;
let dinner = "";
let breakfast = "";
let recipeId = "";
const db = getDb();

beforeAll(async () => {
  seed = await seedCalendar();
  // Weeks start on Monday here: 2031-03-10 to 2031-03-16.
  await db.household.updateMany({ data: { weekStart: 1 } });
  await db.mealSlot.createMany({ data: DEFAULT_MEAL_SLOTS.map((slot) => ({ ...slot })) });
  dinner = (await db.mealSlot.findFirstOrThrow({ where: { kind: "dinner" } })).id;
  breakfast = (await db.mealSlot.findFirstOrThrow({ where: { kind: "breakfast" } })).id;
  recipeId = (await db.recipe.create({ data: { title: "Soup", servings: 4 } })).id;
});

afterAll(async () => {
  await seed.listener.stop();
  await db.$disconnect();
});

/**
 * Plans a meal directly.
 *
 * @param date - Its day.
 * @param data - Its slot, and recipe or free text.
 * @param data.slotId - The slot; dinner by default.
 * @param data.recipeId - The recipe.
 * @param data.freeText - Or the free text.
 * @returns The entry row.
 */
const plan = (date: string, data: { slotId?: string; recipeId?: string; freeText?: string }) =>
  db.mealEntry.create({ data: { date: new Date(`${date}T00:00:00Z`), slotId: dinner, ...data } });

/**
 * The meals of a week.
 *
 * @param day - Any day of it.
 * @returns Their dates and texts.
 */
async function meals(day: string): Promise<string[]> {
  const response = await call(WEEK, "GET", `/api/v1/meal-plan?week=${day}`, {
    principal: seed.adult,
  });
  return mealWeekSchema
    .parse(await response.json())
    .entries.map(
      (entry) => `${entry.date.toString()} ${entry.freeText ?? entry.recipe?.title ?? ""}`,
    );
}

const create = (body: unknown, principal: Principal = seed.adult) =>
  call(POST, "POST", "/api/v1/meal-templates", { principal, body });
const apply = (id: string, week: string, principal: Principal = seed.adult) =>
  call(APPLY, "POST", `/api/v1/meal-templates/${id}/apply`, {
    principal,
    body: { week },
    params: { id },
  });
const repeat = (week: string, principal: Principal = seed.adult) =>
  call(REPEAT, "POST", "/api/v1/meal-plan/repeat", { principal, body: { week } });

describe("template weeks and Repeat last week", () => {
  it("answers 401 without credentials and 403 for a child, a display without a PIN, and the contributor", async () => {
    expect((await call(GET, "GET", "/api/v1/meal-templates")).status).toBe(401);
    expect(
      (await call(REPEAT, "POST", "/api/v1/meal-plan/repeat", { body: { week: "2031-03-10" } }))
        .status,
    ).toBe(401);
    for (const principal of [seed.child, seed.display, seed.contributor]) {
      expect((await create({ name: "x", fromWeek: "2031-03-10" }, principal)).status).toBe(403);
      expect((await repeat("2031-03-17", principal)).status).toBe(403);
    }
    expect(
      (await call(GET, "GET", "/api/v1/meal-templates", { principal: seed.child })).status,
    ).toBe(200);
  });

  it("MEAL-1, MEAL-8: keeps a week's shown meals, by day of the week, and never a hidden slot's", async () => {
    await plan("2031-03-10", { recipeId });
    await plan("2031-03-12", { freeText: "Tacos" });
    await plan("2031-03-12", { slotId: breakfast, freeText: "Porridge" });
    await db.mealSlot.update({ where: { id: breakfast }, data: { visible: false } });
    const response = await create({ name: "Usual week", fromWeek: "2031-03-14" });
    expect(response.status).toBe(201);
    const template = mealTemplateSchema.parse(await response.json());
    expect(template.entries).toEqual([
      { dayOffset: 0, slotId: dinner, recipeId, memberIds: [] },
      { dayOffset: 2, slotId: dinner, freeText: "Tacos", memberIds: [] },
    ]);
    await db.mealSlot.update({ where: { id: breakfast }, data: { visible: true } });
    const list = mealTemplatesResponseSchema.parse(
      await (await call(GET, "GET", "/api/v1/meal-templates", { principal: seed.display })).json(),
    );
    expect(list.map((row) => row.name)).toEqual(["Usual week"]);
  });

  it("MEAL-1, MEAL-8: repeats last week once however often it's pressed, leaving a hidden slot's meals behind", async () => {
    await db.mealSlot.update({ where: { id: breakfast }, data: { visible: false } });
    expect(copyResultSchema.parse(await (await repeat("2031-03-20")).json())).toEqual({
      added: 2,
      skipped: 0,
    });
    expect(copyResultSchema.parse(await (await repeat("2031-03-17")).json())).toEqual({
      added: 0,
      skipped: 2,
    });
    await db.mealSlot.update({ where: { id: breakfast }, data: { visible: true } });
    expect(await meals("2031-03-17")).toEqual(["2031-03-17 Soup", "2031-03-19 Tacos"]);
  });

  it("MEAL-1, MEAL-8: applies a template, skipping a slot gone or hidden since and a deleted recipe, and reports them", async () => {
    const supper = await db.mealSlot.create({
      data: { kind: "other", name: "Supper", color: "rose", sortOrder: 9 },
    });
    const lunch = await db.mealSlot.findFirstOrThrow({ where: { kind: "lunch" } });
    const gone = await db.recipe.create({ data: { title: "Gone soon", servings: 2 } });
    await plan("2031-03-24", { slotId: supper.id, freeText: "Cheese" });
    await plan("2031-03-25", { slotId: lunch.id, freeText: "Sandwiches" });
    await plan("2031-03-26", { recipeId: gone.id });
    await plan("2031-03-27", { freeText: "Pizza" });
    const template = mealTemplateSchema.parse(
      await (await create({ name: "Busy week", fromWeek: "2031-03-24" })).json(),
    );
    expect(template.entries).toHaveLength(4);
    // Since then: the supper slot is deleted (it had no meals left), lunch is hidden, and the recipe deleted.
    await db.mealEntry.deleteMany({ where: { slotId: supper.id } });
    await db.mealSlot.delete({ where: { id: supper.id } });
    await db.mealSlot.update({ where: { id: lunch.id }, data: { visible: false } });
    await db.recipe.update({ where: { id: gone.id }, data: { deletedAt: new Date() } });
    const result = copyResultSchema.parse(await (await apply(template.id, "2031-04-02")).json());
    expect(result).toEqual({ added: 1, skipped: 3 });
    expect(await meals("2031-04-02")).toEqual(["2031-04-03 Pizza"]);
    // Applying again adds nothing.
    expect(copyResultSchema.parse(await (await apply(template.id, "2031-03-31")).json())).toEqual({
      added: 0,
      skipped: 4,
    });
    await db.mealSlot.update({ where: { id: lunch.id }, data: { visible: true } });
  });

  it("renames and refills a template, deletes it for those who may, and answers 404 for an unknown one", async () => {
    const template = mealTemplateSchema.parse(
      await (await create({ name: "Old name", fromWeek: "2031-03-10" })).json(),
    );
    const patched = mealTemplateSchema.parse(
      await (
        await call(PATCH, "PATCH", `/api/v1/meal-templates/${template.id}`, {
          principal: seed.adult,
          body: { name: "New name", fromWeek: "2031-03-24" },
          params: { id: template.id },
        })
      ).json(),
    );
    expect(patched.name).toBe("New name");
    expect(patched.entries.map((entry) => entry.freeText ?? "recipe")).toContain("Pizza");
    const remove = (principal: Principal) =>
      call(DELETE, "DELETE", `/api/v1/meal-templates/${template.id}`, {
        principal,
        params: { id: template.id },
      });
    expect((await remove(seed.child)).status).toBe(403);
    expect((await remove(seed.adult)).status).toBe(204);
    expect((await remove(seed.adult)).status).toBe(404);
    expect((await apply(template.id, "2031-03-10")).status).toBe(404);
    expect(
      (
        await call(PATCH, "PATCH", `/api/v1/meal-templates/${template.id}`, {
          principal: seed.adult,
          body: { name: "x" },
          params: { id: template.id },
        })
      ).status,
    ).toBe(404);
  });

  it("announces and audits each write", async () => {
    await vi.waitFor(() => {
      expect(seed.notices.some((notice) => notice.entities.includes("meal_template"))).toBe(true);
      expect(seed.notices.some((notice) => notice.entities.includes("meal_entry"))).toBe(true);
    });
    const actions = await db.auditLog.findMany({ select: { action: true, diff: true } });
    const named = (action: string) => actions.filter((row) => row.action === action);
    expect(named("meal_template.create").length).toBeGreaterThan(0);
    expect(named("meal_template.update")).toHaveLength(1);
    expect(named("meal_template.delete")).toHaveLength(1);
    expect(named("meal_plan.repeat")[0]?.diff).toMatchObject({ added: 2, skipped: 0 });
    expect(named("meal_plan.apply")[0]?.diff).toMatchObject({ added: 1, skipped: 3 });
  });
});
