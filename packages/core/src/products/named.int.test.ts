// named.int.test.ts: names that are several things split as they're saved: a recipe's line links each part, and a
// grocery item added or renamed becomes one item per part, or the first with the others in its note.

import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { getDb } from "../db";
import { createListItem, updateListItem } from "../lists/items";
import { createRecipe } from "../meals/recipes";
import type { Principal } from "../principal";

const db = getDb();
let adult: Principal = { kind: "user", userId: "user-a", memberId: null, role: "adult" };
const itemId = "019a2000-0000-7000-8000-000000000001";

let list = "";

/**
 * Adds a grocery item as quick add would.
 *
 * @param text - What was typed.
 * @param id - The id the browser minted, if any.
 * @returns The item as answered.
 */
async function add(text: string, id?: string) {
  return (
    await createListItem(db, adult, list, {
      ...(id === undefined ? {} : { id }),
      text,
      quantity: null,
      unit: null,
      assigneeId: null,
    })
  ).item;
}

/**
 * The list's unchecked items, top first.
 *
 * @returns Each item's text, note, and product's name.
 */
async function items() {
  const rows = await db.listItem.findMany({
    where: { listId: list, deletedAt: null },
    include: { product: true },
    orderBy: { sortOrder: "asc" },
  });
  return rows.map((row) => [row.text, row.note, row.product?.name ?? null]);
}

// Recipes record who added them, so the adult is a member.
beforeAll(async () => {
  const member = await db.member.create({ data: { name: "Ana", color: "coral", role: "adult" } });
  adult = { kind: "user", userId: "user-a", memberId: member.id, role: "adult" };
});

beforeEach(async () => {
  await db.productSplit.deleteMany();
  await db.listItem.deleteMany();
  await db.recipe.deleteMany();
  await db.productKey.deleteMany();
  await db.product.deleteMany();
  await db.list.deleteMany();
  list = (
    await db.list.create({
      data: { name: "Grocery", color: "mint", icon: "cart", type: "grocery", sortOrder: 0 },
    })
  ).id;
});

afterAll(async () => {
  await db.$disconnect();
});

describe("recipe lines", () => {
  it("LST-12: a line naming several things links each, and a choice says so", async () => {
    const recipe = await createRecipe(db, adult, {
      title: "Eggs",
      ingredientLines: [
        "1/2 tsp each kosher salt and freshly ground black pepper",
        "1 tbsp butter or margarine",
        "2 cups chicken and dumplings",
        "2 eggs",
      ],
    });
    const products = new Map(
      (await db.product.findMany()).map((product) => [product.id, product.name]),
    );
    const named = recipe.ingredients.map((line) => ({
      products: (line.productIds ?? [line.productId]).map((id) => products.get(id ?? "")),
      either: line.either,
    }));
    expect(named).toEqual([
      { products: ["kosher salt", "freshly ground black pepper"], either: false },
      { products: ["butter", "margarine"], either: true },
      // Dumplings aren't a known thing, so the rules only propose this one (#1147): one product, as before.
      { products: ["chicken and dumplings"], either: undefined },
      { products: ["eggs"], either: undefined },
    ]);
  });

  // #1368: the parser reads "salt, pepper, and paprika" as salt with a note, so the line linked only salt.
  it("LST-12: a comma list links each thing, and a line keyed alike keeps its one product", async () => {
    const recipe = await createRecipe(db, adult, {
      title: "Roast",
      ingredientLines: ["salt, pepper, and paprika", "1 tsp salt", "2 onions, peeled and chopped"],
    });
    const products = new Map(
      (await db.product.findMany()).map((product) => [product.id, product.name]),
    );
    expect(
      recipe.ingredients.map((line) => ({
        name: line.name,
        note: line.note,
        products: (line.productIds ?? [line.productId]).map((id) => products.get(id ?? "")),
      })),
    ).toEqual([
      // The note was the list's rest, so the whole list is the name and nothing shows twice.
      { name: "salt, pepper, and paprika", note: null, products: ["salt", "pepper", "paprika"] },
      { name: "salt", note: null, products: ["salt"] },
      // Peeled and chopped aren't things, so the note stays a note.
      { name: "onions", note: "peeled and chopped", products: ["onions"] },
    ]);
  });

  it("LST-12: follows a name's verdict, split or kept, over the rules", async () => {
    await db.productSplit.createMany({
      data: [
        {
          key: "chicken and dumpling",
          parts: ["chicken", "dumplings"],
          joiner: "and",
          status: "split",
          judge: "rules",
        },
        {
          key: "salt and pepper",
          parts: ["salt", "pepper"],
          joiner: "and",
          status: "kept",
          judge: "rules",
        },
      ],
    });
    const recipe = await createRecipe(db, adult, {
      title: "Stew",
      ingredientLines: ["chicken and dumplings", "salt and pepper"],
    });
    expect(recipe.ingredients.map((line) => line.productIds?.length ?? 1)).toEqual([2, 1]);
  });
});

describe("grocery items", () => {
  it("LST-12: an and name becomes an item for each part, once even when replayed", async () => {
    await add("milk");
    const item = await add("salt and pepper", itemId);
    expect(item.text).toBe("salt");
    await add("salt and pepper", itemId);
    expect(await items()).toEqual([
      ["salt", null, "salt"],
      ["pepper", null, "pepper"],
      ["milk", null, "milk"],
    ]);
  });

  it("LST-12: a comma list becomes an item for each thing", async () => {
    await add("salt, pepper and paprika");
    expect(await items()).toEqual([
      ["salt", null, "salt"],
      ["pepper", null, "pepper"],
      ["paprika", null, "paprika"],
    ]);
  });

  it("LST-12: an or name is the first part's item, with the others in its note", async () => {
    await add("butter or margarine");
    expect(await items()).toEqual([["butter", "or margarine", "butter"]]);
  });

  it("LST-12: keeps a known single thing whole", async () => {
    await add("half and half");
    expect(await items()).toEqual([["half and half", null, "half and half"]]);
  });

  it("LST-12: a rename to an and name adds the other parts after it", async () => {
    const milk = await add("milk");
    await add("bread");
    const renamed = await updateListItem(db, adult, list, milk.id, { text: "salt and pepper" });
    expect(renamed.text).toBe("salt");
    expect(await items()).toEqual([
      ["bread", null, "bread"],
      ["salt", null, "salt"],
      ["pepper", null, "pepper"],
    ]);
  });
});
