// last-used.int.test.ts: a product's last used, worked out when the products are read.

// The last day a live recipe naming it was made, from a planned day that has passed or the Made it log, while a hidden
// slot's meals, a future day's, a deleted recipe's, and a line taken out of a recipe don't count.

import { Temporal, parseIngredientLines } from "@app/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getDb } from "../db";
import { fromPlainDate } from "../db/dates";
import { householdToday } from "../meals/history";
import type { Principal } from "../principal";
import { listProducts } from "./products";

const db = getDb();
const adult: Principal = {
  kind: "user",
  userId: "adult",
  memberId: "019a0000-0000-7000-8000-000000000002",
  role: "adult",
};
let today = Temporal.PlainDate.from("2031-03-14");

afterAll(async () => {
  await db.$disconnect();
});

/**
 * A recipe whose lines name the products given, in order.
 *
 * @param title - Its title.
 * @param lines - Its lines with each one's product.
 * @param deleted - Whether it was deleted.
 * @returns Its id.
 */
async function recipe(title: string, lines: [string, string][], deleted = false): Promise<string> {
  const ingredients = parseIngredientLines(lines.map(([line]) => line)).map((line, index) => ({
    ...line,
    productId: lines[index]?.[1] ?? null,
  }));
  const row = await db.recipe.create({
    data: { title, servings: 2, ingredients, ...(deleted ? { deletedAt: new Date() } : {}) },
  });
  return row.id;
}

beforeAll(async () => {
  await db.household.create({ data: { name: "The Parkers", timezone: "UTC" } });
  today = await householdToday(db);
});

describe("lastUsedOn", () => {
  it("LST-10: is the last day a live recipe naming the product was made, planned or logged, and nothing else", async () => {
    const product = async (name: string) => (await db.product.create({ data: { name } })).id;
    const milk = await product("milk");
    const eggs = await product("eggs");
    const honey = await product("honey");
    const salt = await product("salt");
    const dinner = await db.mealSlot.create({
      data: { kind: "dinner", color: "coral", sortOrder: 0 },
    });
    const hidden = await db.mealSlot.create({
      data: { kind: "breakfast", color: "sunflower", sortOrder: 1, visible: false },
    });
    const day = (days: number) => fromPlainDate(today.add({ days }));
    // Pancakes, planned three days ago and twice before; honey was once a line of it, and is no longer.
    const pancakes = await recipe("Pancakes", [
      ["300 ml milk", milk],
      ["2 eggs", eggs],
    ]);
    // An omelette, planned only in a hidden slot and next week, and made yesterday by the Made it log.
    const omelette = await recipe("Omelette", [["3 eggs", eggs]]);
    // A deleted recipe made yesterday: its honey and salt don't count.
    const gone = await recipe(
      "Gone",
      [
        ["1 tbsp honey", honey],
        ["Salt", salt],
      ],
      true,
    );
    await db.mealEntry.createMany({
      data: [
        { date: day(-3), slotId: dinner.id, recipeId: pancakes },
        { date: day(-10), slotId: dinner.id, recipeId: pancakes },
        { date: day(-2), slotId: hidden.id, recipeId: omelette },
        { date: day(5), slotId: dinner.id, recipeId: omelette },
        { date: day(-1), slotId: dinner.id, recipeId: gone },
      ],
    });
    await db.recipeCook.create({ data: { recipeId: omelette, madeOn: day(-1) } });

    const used = new Map(
      (await listProducts(db, adult)).map((entry) => [
        entry.name,
        entry.lastUsedOn?.toString() ?? null,
      ]),
    );
    expect(Object.fromEntries(used)).toEqual({
      eggs: today.subtract({ days: 1 }).toString(),
      honey: null,
      milk: today.subtract({ days: 3 }).toString(),
      salt: null,
    });
  });
});
