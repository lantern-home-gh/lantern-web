// cooks.int.test.ts: Made it, and a rating refused by PATCH.

// - Made it records a day, the household's today unless one is sent, with an optional note. It is open to adults,
//   admins, and an elevated display, and refused to a child, the contributor, and a display without a PIN, for a day
//   still to come, and for an unknown or deleted recipe.
// - The recipe and the box then show when it was last made and how often, the plan's past days included, each day once.
// - Removing a Made it is for those who may delete records, and only from its own recipe.
// - PATCH refuses a rating, each member's own since #1804 (rating/rating.int.test.ts).
// - Every Made it write is announced and audited.

process.env.APP_BASE_URL = "http://localhost:3000";
process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";

import { getDb, householdToday, type Principal } from "@app/core";
import { recipeCookSchema, recipeSchema, recipesResponseSchema, type Temporal } from "@app/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { call, seedCalendar, type EventSeed } from "../../../events/test-support";
import { GET as GET_BOX, POST as CREATE } from "../../route";
import { DELETE as DELETE_RECIPE, GET, PATCH } from "../route";
import { DELETE } from "./[cookId]/route";
import { POST } from "./route";

vi.mock("@/server/principal", () => import("../../../events/test-support"));

let seed: EventSeed;
let elevated: Principal;
let today: Temporal.PlainDate;

beforeAll(async () => {
  seed = await seedCalendar();
  elevated = {
    kind: "device-elevated",
    deviceId: "display-1",
    memberId: seed.ids.adult,
    role: "adult",
  };
  today = await householdToday(getDb());
});

afterAll(async () => {
  await seed.listener.stop();
  await getDb().$disconnect();
});

/**
 * Adds a recipe as the adult.
 *
 * @param title - Its title.
 * @returns Its id.
 */
async function newRecipe(title: string): Promise<string> {
  const response = await call(CREATE, "POST", "/api/v1/recipes", {
    principal: seed.adult,
    body: { title },
  });
  return recipeSchema.parse(await response.json()).id;
}

const made = (id: string, body: unknown, principal: Principal = seed.adult) =>
  call(POST, "POST", `/api/v1/recipes/${id}/cooks`, { principal, body, params: { id } });
const unmade = (id: string, cookId: string, principal: Principal = seed.admin) =>
  call(DELETE, "DELETE", `/api/v1/recipes/${id}/cooks/${cookId}`, {
    principal,
    params: { id, cookId },
  });
const read = async (id: string) =>
  recipeSchema.parse(
    await (
      await call(GET, "GET", `/api/v1/recipes/${id}`, { principal: seed.child, params: { id } })
    ).json(),
  );

describe("/api/v1/recipes/:id/cooks", () => {
  it("answers 401 without credentials, and refuses a child, a display without a PIN, and the contributor", async () => {
    const id = await newRecipe("Gatekept");
    expect(
      (await call(POST, "POST", `/api/v1/recipes/${id}/cooks`, { body: {}, params: { id } }))
        .status,
    ).toBe(401);
    expect(await (await made(id, {}, seed.child)).json()).toMatchObject({ code: "forbidden" });
    expect(await (await made(id, {}, seed.display)).json()).toMatchObject({
      code: "pin_required",
    });
    expect((await made(id, {}, seed.contributor)).status).toBe(403);
  });

  it("MEAL-3: records today, with a note, for an admin, an adult, and an elevated display", async () => {
    const id = await newRecipe("Pancakes");
    for (const principal of [seed.admin, seed.adult, elevated]) {
      const response = await made(id, { note: "  Kids loved it  " }, principal);
      expect(response.status).toBe(201);
      const cook = recipeCookSchema.parse(await response.json());
      expect(cook.date.toString()).toBe(today.toString());
      expect(cook.note).toBe("Kids loved it");
    }
    // An empty note is none.
    expect(recipeCookSchema.parse(await (await made(id, { note: "   " })).json()).note).toBeNull();
    const recipe = await read(id);
    // Four Made its on one day are one day made.
    expect(recipe.lastMadeOn?.toString()).toBe(today.toString());
    expect(recipe.timesMade).toBe(1);
    expect(recipe.cooks.map((cook) => cook.memberId).sort()).toEqual(
      [seed.ids.admin, seed.ids.adult, seed.ids.adult, seed.ids.adult].sort(),
    );
  });

  it("MEAL-3: counts the plan's past days with Made it, a day once, but not today's plan", async () => {
    const id = await newRecipe("Curry");
    const never = await newRecipe("Never made");
    const slot = await getDb().mealSlot.create({
      data: { kind: "dinner", color: "coral", sortOrder: 0 },
    });
    for (const date of [today.subtract({ days: 1 }), today.subtract({ days: 3 }), today]) {
      await getDb().mealEntry.create({
        data: { date: new Date(`${date.toString()}T00:00:00Z`), slotId: slot.id, recipeId: id },
      });
    }
    // The day before is planned too, so it counts once; ten days ago only Made it has.
    for (const date of [today.subtract({ days: 1 }), today.subtract({ days: 10 })]) {
      expect((await made(id, { date: date.toString(), note: null })).status).toBe(201);
    }
    const recipe = await read(id);
    expect(recipe.lastMadeOn?.toString()).toBe(today.subtract({ days: 1 }).toString());
    expect(recipe.timesMade).toBe(3);
    expect(recipe.cooks.map((cook) => cook.date.toString())).toEqual([
      today.subtract({ days: 1 }).toString(),
      today.subtract({ days: 10 }).toString(),
    ]);
    const box = recipesResponseSchema.parse(
      await (await call(GET_BOX, "GET", "/api/v1/recipes", { principal: seed.display })).json(),
    );
    expect(box.find((summary) => summary.id === id)).toMatchObject({ timesMade: 3 });
    expect(box.find((summary) => summary.id === never)).toMatchObject({
      lastMadeOn: null,
      timesMade: 0,
    });
  });

  it("refuses a day still to come, and an unknown or deleted recipe", async () => {
    const id = await newRecipe("Later");
    expect(
      await (await made(id, { date: today.add({ days: 1 }).toString() })).json(),
    ).toMatchObject({ status: 422, code: "future_date" });
    expect((await made("0190f3a0-0000-7000-8000-00000000dead", {})).status).toBe(404);
    await call(DELETE_RECIPE, "DELETE", `/api/v1/recipes/${id}`, {
      principal: seed.admin,
      params: { id },
    });
    expect((await made(id, {})).status).toBe(404);
  });

  it("removes a Made it for those who may delete records, and only from its own recipe", async () => {
    const id = await newRecipe("Mistake");
    const other = await newRecipe("Another");
    const cook = recipeCookSchema.parse(await (await made(id, {})).json());
    for (const principal of [seed.child, seed.display, seed.contributor]) {
      expect((await unmade(id, cook.id, principal)).status).toBe(403);
    }
    expect((await unmade(other, cook.id)).status).toBe(404);
    expect((await unmade(id, cook.id, seed.adult)).status).toBe(204);
    expect((await unmade(id, cook.id)).status).toBe(404);
    expect(await read(id)).toMatchObject({ lastMadeOn: null, timesMade: 0, cooks: [] });
  });

  // A rating is each member's own, through PUT /recipes/:id/rating (#1804). PATCH took an older bundle's stars for one
  // release (#1843) and refuses any again since #1845, even whole ones, leaving the recipe's ratings as they were.
  it("MEAL-3: refuses a rating in a recipe's change", async () => {
    const id = await newRecipe("Rated");
    for (const rating of [4, null, 0, 6, 4.5, "five"]) {
      const response = await call(PATCH, "PATCH", `/api/v1/recipes/${id}`, {
        principal: seed.adult,
        body: { rating },
        params: { id },
      });
      expect(response.status, String(rating)).toBe(400);
    }
    expect(
      recipeSchema.parse(
        await (
          await call(GET, "GET", `/api/v1/recipes/${id}`, {
            principal: seed.adult,
            params: { id },
          })
        ).json(),
      ).ratingSummary,
    ).toEqual({ average: null, count: 0, mine: null });
  });

  it("announces and audits Made it and its removal", async () => {
    const id = await newRecipe("Announced");
    const cook = recipeCookSchema.parse(await (await made(id, { note: "Yes" })).json());
    expect((await unmade(id, cook.id)).status).toBe(204);
    // The recipe's own creation, then Made it and its removal.
    await vi.waitFor(() => {
      expect(
        seed.notices.filter(
          (notice) => notice.entities.includes("recipe") && notice.ids?.includes(id),
        ),
      ).toHaveLength(3);
    });
    const actions = await getDb().auditLog.findMany({
      where: { entityId: cook.id },
      select: { action: true },
    });
    expect(actions.map((row) => row.action).sort()).toEqual([
      "recipe_cook.create",
      "recipe_cook.delete",
    ]);
  });
});
