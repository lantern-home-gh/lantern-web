// route.int.test.ts: POST /api/v1/meal-plan/to-grocery: who may add; milk merging into the unchecked milk (never a
// checked item); flour by weight and flour by volume staying two items; a week linking every recipe an item came from.

// Also scaling; excluded lines; both 422s; two adds at once leaving no duplicates; a hidden slot's meals left out until it
// is shown again; merging by product across names, a merged product's lines joining the kept one's item, a line's note
// left on the recipe, and a generic list's items without products; notices and audit rows.

process.env.APP_BASE_URL = "http://localhost:3000";
process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";

import { DEFAULT_MEAL_SLOTS, createRecipe, getDb, mergeProducts, type Principal } from "@app/core";
import { parseIngredientLines, productKey, toGroceryResultSchema } from "@app/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { call, seedCalendar, type EventSeed } from "../../events/test-support";
import { POST } from "./route";

vi.mock("@/server/principal", () => import("../../events/test-support"));

let seed: EventSeed;
let pancakes = "";
let cake = "";
let dinner = "";
const db = getDb();

beforeAll(async () => {
  seed = await seedCalendar();
  await db.household.updateMany({ data: { weekStart: 1, units: "metric" } });
  await db.mealSlot.createMany({ data: DEFAULT_MEAL_SLOTS.map((slot) => ({ ...slot })) });
  dinner = (await db.mealSlot.findFirstOrThrow({ where: { kind: "dinner" } })).id;
  const recipe = (title: string, servings: number, lines: string[]) =>
    db.recipe.create({ data: { title, servings, ingredients: parseIngredientLines(lines) } });
  pancakes = (await recipe("Pancakes", 2, ["300 ml milk", "100 g flour", "2 eggs"])).id;
  cake = (await recipe("Cake", 4, ["250 ml milk", "1 cup flour", "3 eggs", "Optional: sprinkles"]))
    .id;
  await db.list.create({
    data: {
      name: "Grocery",
      color: "lime",
      type: "grocery",
      icon: "🛒",
      isDefaultGrocery: true,
      sortOrder: 0,
    },
  });
});

afterAll(async () => {
  await seed.listener.stop();
  await db.$disconnect();
});

/**
 * A new grocery list, with items already on it.
 *
 * @param rows - Text, quantity, unit, and whether checked.
 * @returns Its id.
 */
async function list(
  rows: [string, number | null, string | null, boolean?][] = [],
): Promise<string> {
  const row = await db.list.create({
    data: { name: "Shop", color: "lime", type: "grocery", icon: "🛒", sortOrder: 1 },
  });
  await db.listItem.createMany({
    data: rows.map(([text, quantity, unit, checked = false], index) => ({
      listId: row.id,
      text,
      quantity,
      unit,
      checked,
      checkedAt: checked ? new Date() : null,
      sortOrder: index,
    })),
  });
  return row.id;
}

/**
 * The live items of a list, as text, quantity, unit, and the recipes they came from.
 *
 * @param listId - The list.
 * @returns The items.
 */
async function items(listId: string) {
  const rows = await db.listItem.findMany({
    where: { listId, deletedAt: null },
    include: { recipes: true },
    orderBy: [{ sortOrder: "asc" }],
  });
  return rows.map((row) => ({
    text: row.text,
    quantity: row.quantity,
    unit: row.unit,
    checked: row.checked,
    recipes: row.recipes.map((link) => link.recipeId).sort(),
  }));
}

const add = (body: unknown, principal: Principal = seed.adult) =>
  call(POST, "POST", "/api/v1/meal-plan/to-grocery", { principal, body });

const displayWith = (editLists: boolean): Principal => ({
  kind: "device",
  deviceId: "display-1",
  permissions: { editEvents: true, editLists },
});

describe("POST /api/v1/meal-plan/to-grocery", () => {
  it("answers 401 without credentials; refuses the contributor and a display with lists off; lets a child and a display with lists on", async () => {
    const body = { source: { kind: "recipe", recipeId: pancakes } };
    expect((await call(POST, "POST", "/api/v1/meal-plan/to-grocery", { body })).status).toBe(401);
    expect((await add(body, seed.contributor)).status).toBe(403);
    expect((await add(body, displayWith(false))).status).toBe(403);
    expect((await add(body, seed.child)).status).toBe(200);
    expect((await add(body, displayWith(true))).status).toBe(200);
  });

  it("MEAL-4: merges milk into the unchecked milk, never into a checked item, and keeps flour by weight and volume apart", async () => {
    const listId = await list([
      ["Milk", 1, "l"],
      ["Eggs", 6, null, true],
      ["Flour", 200, "g"],
    ]);
    const response = await add({ listId, source: { kind: "recipe", recipeId: pancakes } });
    expect(toGroceryResultSchema.parse(await response.json())).toMatchObject({
      listId,
      added: 1,
      merged: 2,
    });
    expect(
      await add({ listId, source: { kind: "recipe", recipeId: cake } }).then((r) => r.status),
    ).toBe(200);
    const shown = await items(listId);
    expect(shown.find((item) => item.text === "Milk")).toMatchObject({
      quantity: 1.55,
      unit: "l",
      recipes: [cake, pancakes].sort(),
    });
    // The checked eggs stay as they were; new eggs are a new item, and the cake's added to them.
    expect(
      shown
        .filter((item) => item.text.toLowerCase() === "eggs")
        .map((item) => [item.checked, item.quantity]),
    ).toEqual([
      [false, 5],
      [true, 6],
    ]);
    // 200 g + 100 g of flour by weight; the cake's cup of flour is its own item.
    expect(
      shown
        .filter((item) => item.text.toLowerCase() === "flour")
        .map((item) => [item.quantity, item.unit]),
    ).toEqual([
      [1, "cup"],
      [300, "g"],
    ]);
  });

  it("MEAL-4: scales a recipe to the servings asked for, and leaves out excluded lines", async () => {
    const listId = await list();
    await add({
      listId,
      source: { kind: "recipe", recipeId: pancakes, servings: 4 },
      exclude: [{ recipeId: pancakes, index: 1 }],
    });
    expect((await items(listId)).map((item) => [item.text, item.quantity, item.unit])).toEqual([
      ["milk", 600, "ml"],
      ["eggs", 4, null],
    ]);
  });

  // LST-12: the lines name products as the save would split them, so each part of "and" is an item, and "or" one.
  it("LST-12, MEAL-4: adds each part of an and line, and the part chosen of an or line", async () => {
    const listId = await list();
    const toast = (
      await db.recipe.create({
        data: {
          title: "Toast",
          servings: 1,
          ingredients: parseIngredientLines([
            "salt and pepper to taste",
            "1 tbsp butter or margarine",
            "2 slices bread",
          ]),
        },
      })
    ).id;
    await add({ listId, source: { kind: "recipe", recipeId: toast } });
    expect((await items(listId)).map((item) => [item.text, item.quantity, item.unit])).toEqual([
      ["salt", null, null],
      ["pepper", null, null],
      ["butter", 1, "tbsp"],
      ["bread", 2, "slice"],
    ]);
    const other = await list();
    await add({
      listId: other,
      source: { kind: "recipe", recipeId: toast },
      exclude: [
        { recipeId: toast, index: 0 },
        { recipeId: toast, index: 2 },
      ],
      choose: [{ recipeId: toast, index: 1, part: 1 }],
    });
    expect((await items(other)).map((item) => item.text)).toEqual(["margarine"]);
  });

  it("MEAL-1, MEAL-4: adds a week's recipes, links every recipe an item came from, and leaves out a hidden slot's meals", async () => {
    const breakfast = (await db.mealSlot.findFirstOrThrow({ where: { kind: "breakfast" } })).id;
    const date = (day: string) => new Date(`${day}T00:00:00Z`);
    await db.mealEntry.createMany({
      data: [
        { date: date("2031-03-10"), slotId: dinner, recipeId: pancakes },
        { date: date("2031-03-12"), slotId: dinner, recipeId: cake },
        { date: date("2031-03-13"), slotId: dinner, freeText: "Takeaway" },
        { date: date("2031-03-17"), slotId: dinner, recipeId: cake },
        { date: date("2031-03-11"), slotId: breakfast, recipeId: cake },
      ],
    });
    await db.mealSlot.update({ where: { id: breakfast }, data: { visible: false } });
    const listId = await list();
    await add({ listId, source: { kind: "week", week: "2031-03-14" } });
    const milk = (await items(listId)).find((item) => item.text === "milk");
    // 300 ml + 250 ml: the hidden breakfast's cake and next week's aren't counted.
    expect(milk).toMatchObject({ quantity: 550, unit: "ml", recipes: [cake, pancakes].sort() });
    await db.mealSlot.update({ where: { id: breakfast }, data: { visible: true } });
    const again = await list();
    await add({ listId: again, source: { kind: "week", week: "2031-03-14" } });
    expect((await items(again)).find((item) => item.text === "milk")?.quantity).toBe(800);
    const day = await list();
    await add({ listId: day, source: { kind: "day", date: "2031-03-12" } });
    expect((await items(day)).find((item) => item.text === "milk")?.quantity).toBe(250);
  });

  // LST-10: a recipe's scallions and the list's spring onions are one product once the household says so, so they merge.
  it("LST-10, MEAL-4: merges by product across names, keeps a line's note on the recipe, and links new items", async () => {
    const onions = await db.product.create({
      data: {
        name: "Spring onions",
        category: "produce",
        keys: { create: [{ key: productKey("spring onions") }, { key: productKey("scallions") }] },
      },
    });
    const listId = await list([["Spring onions", 2, null]]);
    await db.listItem.updateMany({ where: { listId }, data: { productId: onions.id } });
    const stirFry = await createRecipe(db, seed.adult, {
      title: "Stir fry",
      ingredientLines: ["4 scallions", "2 cloves garlic, minced"],
    });
    expect(stirFry.ingredients[0]?.productId).toBe(onions.id);
    const garlic = stirFry.ingredients[1]?.productId;
    await add({ listId, source: { kind: "recipe", recipeId: stirFry.id } });
    const rows = await db.listItem.findMany({ where: { listId }, orderBy: { sortOrder: "asc" } });
    expect(rows.map((row) => [row.text, row.quantity, row.unit, row.note, row.productId])).toEqual([
      // MEAL-4: the line's note says how it's prepared, so it stays on the recipe.
      ["garlic", 2, "clove", null, garlic],
      ["Spring onions", 6, null, null, onions.id],
    ]);
    const recipe = await db.recipe.findUniqueOrThrow({ where: { id: stirFry.id } });
    expect(JSON.stringify(recipe.ingredients)).toContain('"note":"minced"');
  });

  it("LST-10: a merged product's lines join the kept product's item; a generic list's items get no product", async () => {
    // A name of its own: the adds above made "milk".
    const soya = await db.product.create({
      data: { name: "Soya milk", category: "dairy_eggs", keys: { create: [{ key: "soya milk" }] } },
    });
    const listId = await list([["Soya milk", 1, "l"]]);
    await db.listItem.updateMany({ where: { listId }, data: { productId: soya.id } });
    const porridge = await createRecipe(db, seed.adult, {
      title: "Porridge",
      ingredientLines: ["200 ml oat milk"],
    });
    const oat = porridge.ingredients[0]?.productId ?? "";
    expect(oat).not.toBe(soya.id);
    // Before the merge, oat milk is a thing of its own.
    const generic = await db.list.create({
      data: { name: "Camping", color: "lime", type: "generic", icon: "⛺", sortOrder: 2 },
    });
    await add({ listId: generic.id, source: { kind: "recipe", recipeId: porridge.id } });
    expect(
      await db.listItem.findMany({
        where: { listId: generic.id },
        select: { text: true, productId: true, category: true },
      }),
    ).toEqual([{ text: "oat milk", productId: null, category: null }]);
    await mergeProducts(db, seed.admin, oat, soya.id);
    await add({ listId, source: { kind: "recipe", recipeId: porridge.id } });
    expect((await items(listId)).map((item) => [item.text, item.quantity, item.unit])).toEqual([
      ["Soya milk", 1.2, "l"],
    ]);
  });

  it("answers 422 for an unknown list, and with no default grocery list", async () => {
    const unknown = await add({
      listId: "0190f3a0-0000-7000-8000-000000000000",
      source: { kind: "recipe", recipeId: pancakes },
    });
    expect(await unknown.json()).toMatchObject({ status: 422, code: "unknown_list" });
    await db.list.updateMany({
      where: { isDefaultGrocery: true },
      data: { isDefaultGrocery: null },
    });
    const none = await add({ source: { kind: "recipe", recipeId: pancakes } });
    expect(await none.json()).toMatchObject({ status: 422, code: "no_grocery_list" });
  });

  it("LST-5: two week-adds at once leave no duplicates", async () => {
    const listId = await list();
    const both = await Promise.all([
      add({ listId, source: { kind: "week", week: "2031-03-14" } }),
      add({ listId, source: { kind: "week", week: "2031-03-14" } }),
    ]);
    expect(both.map((response) => response.status)).toEqual([200, 200]);
    // Flour by weight and flour by volume are two items by design; no name and unit appears twice.
    const keys = (await items(listId)).map((item) => `${item.text} ${item.unit ?? ""}`);
    expect(new Set(keys).size).toBe(keys.length);
    expect((await items(listId)).find((item) => item.text === "milk")?.quantity).toBe(1600);
  });

  it("announces and audits each add", async () => {
    await vi.waitFor(() => {
      expect(seed.notices.some((notice) => notice.entities.includes("list_item"))).toBe(true);
    });
    const audit = await db.auditLog.findFirst({ where: { action: "list.add_from_meals" } });
    expect(audit?.diff).toMatchObject({ source: "recipe" });
  });
});
