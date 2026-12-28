// queries.int.test.ts: rating a recipe and reading the box back take the same few queries however many recipes and
// cooks the box holds, so neither grows with the household's box.

process.env.APP_BASE_URL = "http://localhost:3000";
process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";

import { createDb, setDb } from "@app/core";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { call, seedCalendar, type EventSeed } from "../events/test-support";
import { PUT } from "./[id]/rating/route";
import { GET as GET_ONE } from "./[id]/route";
import { GET } from "./route";

vi.mock("@/server/principal", () => import("../events/test-support"));

/** Every Prisma operation counted, transactions' too, through a client the routes share (`setDb`). */
let queries = 0;
const db = createDb(process.env.DATABASE_URL ?? "").$extends({
  query: {
    $allOperations({ args, query }) {
      queries += 1;
      return query(args);
    },
  },
});
let seed: EventSeed;

/** The rating's write and the recipe it answers with, read in the same request (#1804). */
const RATE_QUERIES = 16;

beforeAll(async () => {
  // NOTE: before anything reads the database, so the routes and the seed use the counting client.
  setDb(db as unknown as Parameters<typeof setDb>[0]);
  seed = await seedCalendar();
});

afterAll(async () => {
  await seed.listener.stop();
  await db.$disconnect();
});

/**
 * Adds recipes, each with lines, steps, and a Made it.
 *
 * @param count - How many.
 * @returns Their ids.
 */
async function addRecipes(count: number): Promise<string[]> {
  const rows = Array.from({ length: count }, (_, index) => ({
    id: crypto.randomUUID(),
    title: `Recipe ${String(index)}`,
    servings: 4,
    ingredients: [
      { raw: "2 cups rice", name: "rice", quantity: 2, unit: "cup", note: null, section: null },
    ],
    steps: [{ text: "Cook it.", section: null }],
  }));
  await db.recipe.createMany({ data: rows });
  await db.recipeCook.createMany({
    data: rows.map((row) => ({ recipeId: row.id, madeOn: new Date(Date.UTC(2030, 0, 1)) })),
  });
  // Each rated by another member, so the box's ratings are read for every recipe (#1804).
  await db.recipeRating.createMany({
    data: rows.map((row) => ({ recipeId: row.id, memberId: seed.ids.admin, stars: 3 })),
  });
  return rows.map((row) => row.id);
}

/**
 * The queries one request takes.
 *
 * @param run - The request.
 * @returns How many, and its status.
 */
async function counted(run: () => Promise<Response>): Promise<{ queries: number; status: number }> {
  const before = queries;
  const response = await run();
  await response.text();
  return { queries: queries - before, status: response.status };
}

/**
 * Rates a recipe, then reads it and the box back, as the screens do after a rating.
 *
 * @param id - The recipe.
 * @param rating - The stars.
 * @returns Each request's query count.
 */
async function rateAndRead(id: string, rating: number) {
  const rate = await counted(() =>
    call(PUT, "PUT", `/api/v1/recipes/${id}/rating`, {
      principal: seed.adult,
      body: { stars: rating },
      params: { id },
      headers: { "Idempotency-Key": crypto.randomUUID() },
    }),
  );
  const one = await counted(() =>
    call(GET_ONE, "GET", `/api/v1/recipes/${id}`, { principal: seed.adult, params: { id } }),
  );
  const box = await counted(() => call(GET, "GET", "/api/v1/recipes", { principal: seed.adult }));
  return { rate, one, box };
}

describe("rating a recipe", () => {
  // #1794: a rating took seconds to show in the app. The server's part is a fixed handful of queries; this keeps it
  // from growing with the box, as a query per recipe would.
  it("MEAL-3: takes the same few queries with 3 recipes as with 203", async () => {
    const [first = ""] = await addRecipes(3);
    // Warm up: the first request of a file also reads the household and its settings for the first time.
    await rateAndRead(first, 2);
    const small = await rateAndRead(first, 4);
    await addRecipes(200);
    const large = await rateAndRead(first, 5);

    for (const step of [small.rate, small.one, small.box, large.rate, large.one, large.box]) {
      expect(step.status).toBe(200);
    }
    expect(large).toEqual(small);
    expect(small.rate.queries).toBeLessThanOrEqual(RATE_QUERIES);
    expect(small.one.queries).toBeLessThanOrEqual(6);
    expect(small.box.queries).toBeLessThanOrEqual(5);
  });
});
