// rating.int.test.ts: PUT and DELETE /api/v1/recipes/:id/rating: each member rates a recipe for themselves, and every
// read shows the household's average, how many rated, and the reader's own.

// - Only a signed-in member rates, and only their own: a display is refused, with a PIN too, and so is the contributor.
// - A rating is cleared with DELETE; setting the same stars again, or clearing none, changes nothing and announces
//   nothing.
// - The average is to one decimal over active members; a deactivated member's rating is kept and counts again once
//   they're back. The box shows it too, and the recipe's own read lists every active member's.
// - An unknown or deleted recipe is a 404, and stars outside one to five a 400.

process.env.APP_BASE_URL = "http://localhost:3000";
process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";

import { getDb, type Principal } from "@app/core";
import { recipeSchema, recipesResponseSchema } from "@app/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { call, seedCalendar, type EventSeed } from "../../../events/test-support";
import { GET as GET_BOX, POST as CREATE } from "../../route";
import { DELETE as DELETE_RECIPE, GET } from "../route";
import { DELETE, PUT } from "./route";

vi.mock("@/server/principal", () => import("../../../events/test-support"));

let seed: EventSeed;
let elevated: Principal;

beforeAll(async () => {
  seed = await seedCalendar();
  elevated = {
    kind: "device-elevated",
    deviceId: "display-1",
    memberId: seed.ids.adult,
    role: "adult",
  };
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

const rate = (id: string, stars: unknown, principal: Principal) =>
  call(PUT, "PUT", `/api/v1/recipes/${id}/rating`, { principal, body: { stars }, params: { id } });
const unrate = (id: string, principal: Principal) =>
  call(DELETE, "DELETE", `/api/v1/recipes/${id}/rating`, { principal, params: { id } });
const read = async (id: string, principal: Principal) =>
  recipeSchema.parse(
    await (await call(GET, "GET", `/api/v1/recipes/${id}`, { principal, params: { id } })).json(),
  );

describe("/api/v1/recipes/:id/rating", () => {
  it("MEAL-3: lets each member rate for themselves, the household seeing the average and each their own", async () => {
    const id = await newRecipe("Tacos");
    expect((await read(id, seed.adult)).ratingSummary).toEqual({
      average: null,
      count: 0,
      mine: null,
    });

    const first = recipeSchema.parse(await (await rate(id, 5, seed.adult)).json());
    expect(first.ratingSummary).toEqual({ average: 5, count: 1, mine: 5 });
    expect((await rate(id, 4, seed.admin)).status).toBe(200);
    expect((await rate(id, 4, seed.child)).status).toBe(200);

    // (5 + 4 + 4) / 3 = 4.33..., to one decimal.
    expect((await read(id, seed.admin)).ratingSummary).toEqual({ average: 4.3, count: 3, mine: 4 });
    expect((await read(id, seed.adult)).ratingSummary.mine).toBe(5);
    // A display reads the average, with no stars of its own.
    expect((await read(id, seed.display)).ratingSummary).toEqual({
      average: 4.3,
      count: 3,
      mine: null,
    });
    // Every active member's, in the members' order: admin, adult, child.
    expect((await read(id, seed.display)).ratings).toEqual([
      { memberId: seed.ids.admin, stars: 4 },
      { memberId: seed.ids.adult, stars: 5 },
      { memberId: seed.ids.child, stars: 4 },
    ]);

    // The box shows the average and the reader's own too, without every member's.
    const box = recipesResponseSchema.parse(
      await (await call(GET_BOX, "GET", "/api/v1/recipes", { principal: seed.child })).json(),
    );
    expect(box.find((recipe) => recipe.id === id)?.ratingSummary).toEqual({
      average: 4.3,
      count: 3,
      mine: 4,
    });
  });

  it("changes one's own rating and clears it, leaving the others'", async () => {
    const id = await newRecipe("Soup");
    await rate(id, 2, seed.adult);
    await rate(id, 4, seed.admin);
    expect(recipeSchema.parse(await (await rate(id, 3, seed.adult)).json()).ratingSummary).toEqual({
      average: 3.5,
      count: 2,
      mine: 3,
    });
    expect(recipeSchema.parse(await (await unrate(id, seed.adult)).json()).ratingSummary).toEqual({
      average: 4,
      count: 1,
      mine: null,
    });
    // Clearing again is no error.
    expect((await unrate(id, seed.adult)).status).toBe(200);
  });

  // A rating is one person's taste: a display rates for nobody, even with an adult's PIN; the contributor reads no
  // recipes at all.
  it("refuses a display, with a PIN too, and the contributor", async () => {
    const id = await newRecipe("Pie");
    for (const principal of [seed.display, elevated, seed.contributor]) {
      expect((await rate(id, 4, principal)).status).toBe(403);
      expect((await unrate(id, principal)).status).toBe(403);
    }
    expect((await read(id, seed.adult)).ratingSummary.count).toBe(0);
  });

  it("answers 400 for stars outside one to five, and 404 for an unknown or deleted recipe", async () => {
    const id = await newRecipe("Bread");
    for (const wrong of [0, 6, 3.5, null, "4"]) {
      expect((await rate(id, wrong, seed.adult)).status, String(wrong)).toBe(400);
    }
    expect((await rate("0190f3a0-0000-7000-8000-00000000dead", 4, seed.adult)).status).toBe(404);
    await call(DELETE_RECIPE, "DELETE", `/api/v1/recipes/${id}`, {
      principal: seed.admin,
      params: { id },
    });
    expect((await rate(id, 4, seed.adult)).status).toBe(404);
  });

  // #1804: a deactivated member's rating is kept, left out of the average while they're away, and back once they are.
  it("leaves a deactivated member's rating out, and counts it again once they're back", async () => {
    const id = await newRecipe("Curry");
    await rate(id, 1, seed.child);
    await rate(id, 5, seed.adult);
    expect((await read(id, seed.adult)).ratingSummary).toMatchObject({ average: 3, count: 2 });

    await getDb().member.update({ where: { id: seed.ids.child }, data: { active: false } });
    const away = await read(id, seed.adult);
    expect(away.ratingSummary).toMatchObject({ average: 5, count: 1 });
    expect(away.ratings.map((rating) => rating.memberId)).toEqual([seed.ids.adult]);
    expect(
      await getDb().recipeRating.count({ where: { recipeId: id, memberId: seed.ids.child } }),
    ).toBe(1);

    await getDb().member.update({ where: { id: seed.ids.child }, data: { active: true } });
    expect((await read(id, seed.adult)).ratingSummary).toMatchObject({ average: 3, count: 2 });
  });

  it("announces a change, and nothing for the same stars again", async () => {
    const id = await newRecipe("Announced");
    const before = seed.notices.length;
    await rate(id, 4, seed.adult);
    await vi.waitFor(() => {
      expect(seed.notices.length).toBeGreaterThan(before);
    });
    const after = seed.notices.length;
    expect(seed.notices.at(-1)).toMatchObject({ entities: ["recipe"], ids: [id] });
    await rate(id, 4, seed.adult);
    await unrate(id, seed.admin);
    // Give a notice time to arrive, had one been sent.
    await new Promise((resolve) => {
      setTimeout(resolve, 300);
    });
    expect(seed.notices.length).toBe(after);
  });
});
