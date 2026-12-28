// backfill.int.test.ts: the one-off backfill of products for a household from before them: nothing for an empty
// database or a household born with products.

// An older household's grocery items, recipe lines, and aisle keywords given products, last bought from what was
// checked off, and to-dos, other lists' items, deleted rows, and unreadable lines left as text; and a second run that
// changes nothing, a product deleted since staying deleted.

import { parseIngredientLines, type Ingredient, type ListType } from "@app/shared";
import { afterAll, describe, expect, it } from "vitest";
import { getDb } from "../db";
import type { Principal } from "../principal";
import { backfillProducts } from "./backfill";
import { deleteProduct } from "./products";

const db = getDb();
const admin: Principal = {
  kind: "user",
  userId: "admin",
  memberId: "019a0000-0000-7000-8000-000000000001",
  role: "admin",
};
const checkedAt = new Date("2031-03-10T18:30:00.000Z");
const clearedAt = new Date("2031-03-12T09:00:00.000Z");

afterAll(async () => {
  await db.$disconnect();
});

/**
 * A recipe's lines with their products, as stored.
 *
 * @param title - The recipe's title.
 * @returns Each line's name and product id.
 */
async function lines(title: string): Promise<[string, string | null][]> {
  const recipe = await db.recipe.findFirstOrThrow({ where: { title } });
  return (recipe.ingredients as Ingredient[]).map((line) => [line.name, line.productId ?? null]);
}

/**
 * The product a key finds.
 *
 * @param key - The key.
 * @returns The product, or null.
 */
async function productOf(key: string) {
  const row = await db.productKey.findUnique({ where: { key }, include: { product: true } });
  return row?.product ?? null;
}

describe("backfillProducts", () => {
  it("does nothing for an empty database", async () => {
    expect(await backfillProducts(db)).toBeNull();
    expect(await db.product.count()).toBe(0);
  });

  it("LST-10: does nothing for a household born with products", async () => {
    const household = await db.household.create({
      data: { name: "The Parkers", timezone: "Europe/London" },
    });
    expect(household.productsLinkedAt).not.toBeNull();
    expect(await backfillProducts(db)).toBeNull();
    // From here on, one from before products, as the migration leaves it.
    await db.household.update({ where: { id: household.id }, data: { productsLinkedAt: null } });
  });

  it("LST-10: gives an older household's grocery items, recipe lines, and keywords their products", async () => {
    const list = (name: string, type: ListType, sortOrder: number) =>
      db.list.create({ data: { name, type, color: "lime", icon: "🛒", sortOrder } });
    const grocery = await list("Grocery", "grocery", 0);
    const market = await list("Market", "grocery", 1);
    const packing = await list("Packing", "generic", 2);
    const todos = await list("To-dos", "todo", 3);
    await db.listItem.createMany({
      data: [
        { listId: grocery.id, text: "Eggs", category: "dairy_eggs", sortOrder: 0 },
        {
          listId: grocery.id,
          text: "milk",
          quantity: 2,
          unit: "l",
          category: "dairy_eggs",
          sortOrder: 1,
        },
        {
          listId: grocery.id,
          text: "Spring onions",
          category: "produce",
          sortOrder: 2,
          checked: true,
          checkedAt,
        },
        { listId: grocery.id, text: "!!", sortOrder: 3 },
        { listId: grocery.id, text: "Old thing", sortOrder: 4, deletedAt: checkedAt },
        // Bought and cleared since: a record of buying (#439).
        {
          listId: grocery.id,
          text: "Bread",
          category: "bakery",
          sortOrder: 5,
          checked: true,
          checkedAt: clearedAt,
          deletedAt: clearedAt,
        },
        { listId: market.id, text: "eggs, large", sortOrder: 0 },
        { listId: packing.id, text: "Tent", sortOrder: 0 },
        { listId: todos.id, text: "Call the plumber", sortOrder: 0 },
      ],
    });
    const recipe = (title: string, ingredients: unknown, deleted = false) =>
      db.recipe.create({
        data: {
          title,
          servings: 2,
          ingredients: ingredients as object[],
          ...(deleted ? { deletedAt: checkedAt } : {}),
        },
      });
    await recipe(
      "Omelette",
      parseIngredientLines(["2 large eggs", "1 cup milk", "1 tsp honey", "!!"]),
    );
    await recipe("Gone", parseIngredientLines(["500 g flour"]), true);
    // Stored by hand, not matching the schema: left as it is, sections and all.
    await recipe("Odd", [{ text: "3 pears", section: "Fruit" }]);
    await db.aisleKeyword.createMany({
      data: [
        // The household's own rules: milk with the drinks, peanut butter with breakfast, and ice in no aisle.
        { keyword: "milk", category: "beverages" },
        { keyword: "peanut butter", category: "breakfast" },
        { keyword: "ice", category: null },
      ],
    });

    expect(await backfillProducts(db)).toEqual({ items: 5, recipes: 1, keywords: 3, bought: 2 });

    const eggs = await productOf("egg");
    const milk = await productOf("milk");
    const onions = await productOf("spring onion");
    // Named and filed after the first item, and the market's eggs are the same product.
    expect(eggs).toMatchObject({ name: "Eggs", category: "dairy_eggs", lastBoughtAt: null });
    expect(onions).toMatchObject({
      name: "Spring onions",
      category: "produce",
      lastBoughtAt: checkedAt,
    });
    // The keyword wins over the item's aisle.
    expect(milk).toMatchObject({ name: "milk", category: "beverages" });
    expect(await productOf("peanut butter")).toMatchObject({
      name: "peanut butter",
      category: "breakfast",
    });
    expect(await productOf("ice")).toMatchObject({ name: "ice", category: null });
    const items = await db.listItem.findMany({ select: { text: true, productId: true } });
    const productIdOf = (text: string) => items.find((item) => item.text === text)?.productId;
    expect(productIdOf("Eggs")).toBe(eggs?.id);
    expect(productIdOf("eggs, large")).toBe(eggs?.id);
    expect(productIdOf("milk")).toBe(milk?.id);
    expect(await productOf("bread")).toMatchObject({
      name: "Bread",
      category: "bakery",
      lastBoughtAt: clearedAt,
    });
    for (const text of ["!!", "Old thing", "Tent", "Call the plumber"]) {
      expect(productIdOf(text)).toBeNull();
    }
    const honey = await productOf("honey");
    expect(await lines("Omelette")).toEqual([
      ["eggs", eggs?.id],
      ["milk", milk?.id],
      ["honey", honey?.id],
      ["!!", null],
    ]);
    expect(await lines("Gone")).toEqual([["flour", null]]);
    expect((await db.recipe.findFirstOrThrow({ where: { title: "Odd" } })).ingredients).toEqual([
      { text: "3 pears", section: "Fruit" },
    ]);
    expect((await db.household.findFirstOrThrow()).productsLinkedAt).not.toBeNull();
  });

  // Why it runs once: deleting a product leaves its items and lines their own text (LST-10), and a second run would
  // link them to a product made again.
  it("LST-10: a second run changes nothing, and a product deleted since stays deleted", async () => {
    const honey = await productOf("honey");
    await deleteProduct(db, admin, honey?.id ?? "");
    const before = {
      products: await db.product.findMany({ orderBy: { id: "asc" } }),
      items: await db.listItem.findMany({ orderBy: { id: "asc" } }),
      recipes: await db.recipe.findMany({ orderBy: { id: "asc" } }),
    };
    expect(await backfillProducts(db)).toBeNull();
    expect({
      products: await db.product.findMany({ orderBy: { id: "asc" } }),
      items: await db.listItem.findMany({ orderBy: { id: "asc" } }),
      recipes: await db.recipe.findMany({ orderBy: { id: "asc" } }),
    }).toEqual(before);
    expect(await lines("Omelette")).toContainEqual(["honey", null]);
    expect(await productOf("honey")).toBeNull();
  });
});
