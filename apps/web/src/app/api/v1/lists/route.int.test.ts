// route.int.test.ts: GET /api/v1/lists: 401 without credentials; every role and a display read the board, with the
// lists in order and their items.

process.env.APP_BASE_URL = "http://localhost:3000";
process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";

import { getDb } from "@app/core";
import { listsResponseSchema } from "@app/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { call, seedHousehold, type Seed } from "../members/test-support";
import { GET } from "./route";

vi.mock("@/server/principal", () => import("../members/test-support"));

let seed: Seed;

beforeAll(async () => {
  seed = await seedHousehold();
  const grocery = await getDb().list.create({
    data: {
      name: "Grocery",
      color: "lime",
      icon: "🛒",
      type: "grocery",
      isDefaultGrocery: true,
      sortOrder: 0,
    },
  });
  await getDb().listItem.create({
    data: {
      listId: grocery.id,
      text: "Milk",
      quantity: 2,
      unit: "l",
      category: "dairy_eggs",
      sortOrder: 1,
    },
  });
});

afterAll(async () => {
  await getDb().$disconnect();
});

describe("GET /api/v1/lists", () => {
  it("answers 401 without credentials", async () => {
    expect((await call(GET, "GET", "/api/v1/lists")).status).toBe(401);
  });

  it("LST-1: shows every role but the contributor, and a display the board", async () => {
    for (const principal of [seed.admin, seed.adult, seed.child, seed.display]) {
      const response = await call(GET, "GET", "/api/v1/lists", { principal });
      expect(response.status).toBe(200);
      const [grocery] = listsResponseSchema.parse(await response.json());
      expect(grocery).toMatchObject({ name: "Grocery", isDefaultGrocery: true, uncheckedCount: 1 });
      expect(grocery?.items[0]).toMatchObject({
        text: "Milk",
        quantity: 2,
        unit: "l",
        category: "dairy_eggs",
        recipeIds: [],
        dueDate: null,
        dueTime: null,
        note: null,
      });
    }
    // The contributor reads only what Photos needs (APP-5).
    expect((await call(GET, "GET", "/api/v1/lists", { principal: seed.contributor })).status).toBe(
      403,
    );
  });
});
