// splits.int.test.ts: splitting a product whose name is several things: its parts found or made, lines and items moved,
// the product gone, and the name recorded as split.

import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { getDb } from "../db";
import { splitProductIn } from "./splits";

const db = getDb();

let list = "";

/**
 * Makes a product with its key.
 *
 * @param name - Its name, which is also its key here.
 * @returns Its id.
 */
async function product(name: string): Promise<string> {
  const { id } = await db.product.create({
    data: { name, category: "pantry", keys: { create: { key: name.toLowerCase() } } },
  });
  return id;
}

/**
 * Makes a grocery item for a product.
 *
 * @param productId - The product.
 * @param fields - What differs from an unchecked item at the top of the list.
 * @param fields.text - Its text.
 * @param fields.sortOrder - Its place.
 * @param fields.checked - Whether it's checked.
 * @param fields.note - Its note.
 * @returns Its id.
 */
async function item(
  productId: string,
  fields: { text?: string; sortOrder?: number; checked?: boolean; note?: string } = {},
): Promise<string> {
  const { id } = await db.listItem.create({
    data: {
      listId: list,
      text: fields.text ?? "x",
      productId,
      sortOrder: 0,
      ...fields,
      // A checked item carries when, as the table's CHECK asks.
      ...(fields.checked === true ? { checkedAt: new Date() } : {}),
    },
  });
  return id;
}

beforeEach(async () => {
  await db.productSplit.deleteMany();
  await db.listItem.deleteMany();
  await db.recipe.deleteMany();
  await db.productKey.deleteMany();
  await db.product.deleteMany();
  await db.list.deleteMany();
  await db.auditLog.deleteMany();
  list = (
    await db.list.create({
      data: { name: "Grocery", color: "mint", icon: "cart", type: "grocery", sortOrder: 0 },
    })
  ).id;
});

afterAll(async () => {
  await db.$disconnect();
});

describe("splitProductIn", () => {
  it("LST-12: moves lines and items to the parts and deletes the product", async () => {
    const both = await product("salt and pepper");
    const salt = await product("salt");
    const recipe = await db.recipe.create({
      data: {
        title: "Eggs",
        servings: 2,
        ingredients: [
          { text: "salt and pepper to taste", name: "salt and pepper", productId: both },
          { text: "2 eggs", name: "eggs", productId: null },
        ],
      },
    });
    const open = await item(both, { text: "salt and pepper", sortOrder: 1, note: "fine" });
    const next = await item(salt, { text: "salt", sortOrder: 2 });
    const done = await item(both, { checked: true });

    const parts = await db.$transaction((tx) =>
      splitProductIn(tx, "system", both, { parts: ["salt", "pepper"], joiner: "and" }),
    );

    // Salt was known; pepper is made, in the starter map's category.
    expect(parts[0]).toBe(salt);
    const pepper = await db.product.findUniqueOrThrow({
      where: { id: parts[1] ?? "" },
      include: { keys: true },
    });
    expect(pepper).toMatchObject({ name: "pepper", category: "produce" });
    expect(pepper.keys.map((key) => key.key)).toEqual(["pepper"]);

    const lines = (await db.recipe.findUniqueOrThrow({ where: { id: recipe.id } })).ingredients;
    expect(lines).toEqual([
      {
        text: "salt and pepper to taste",
        name: "salt and pepper",
        productId: salt,
        productIds: [salt, pepper.id],
        either: false,
      },
      { text: "2 eggs", name: "eggs", productId: null },
    ]);

    // The open item is salt now, and pepper follows it, before the next item, with its note.
    const items = await db.listItem.findMany({
      where: { listId: list, checked: false },
      orderBy: { sortOrder: "asc" },
    });
    expect(items.map((row) => [row.id === open, row.text, row.productId, row.note])).toEqual([
      [true, "salt", salt, "fine"],
      [false, "pepper", pepper.id, "fine"],
      [false, "salt", salt, null],
    ]);
    expect(items[2]?.id).toBe(next);
    expect((await db.listItem.findUniqueOrThrow({ where: { id: done } })).productId).toBe(salt);

    const gone = await db.product.findUniqueOrThrow({
      where: { id: both },
      include: { keys: true },
    });
    expect(gone.deletedAt).not.toBeNull();
    expect(gone.keys).toEqual([]);
    expect(
      await db.productSplit.findUniqueOrThrow({ where: { key: "salt and pepper" } }),
    ).toMatchObject({
      parts: ["salt", "pepper"],
      joiner: "and",
      status: "split",
      judge: "rules",
      decidedById: null,
    });
    expect(await db.auditLog.findFirst({ where: { action: "product.split" } })).toMatchObject({
      entityId: both,
    });
  });

  it("LST-12: keeps an or item as the first part, with the others in its note", async () => {
    const choice = await product("butter or margarine");
    const open = await item(choice, { text: "butter or margarine", note: "salted" });
    const recipe = await db.recipe.create({
      data: {
        title: "Toast",
        servings: 1,
        ingredients: [
          { text: "butter or margarine", name: "butter or margarine", productId: choice },
        ],
      },
    });

    const [butter, margarine] = await db.$transaction((tx) =>
      splitProductIn(tx, "ai", choice, { parts: ["butter", "margarine"], joiner: "or" }),
    );

    expect(await db.listItem.findMany({ where: { listId: list } })).toEqual([
      expect.objectContaining({
        id: open,
        text: "butter",
        productId: butter,
        note: "salted, or margarine",
      }),
    ]);
    const [line] = (await db.recipe.findUniqueOrThrow({ where: { id: recipe.id } }))
      .ingredients as Record<string, unknown>[];
    expect(line).toMatchObject({
      productId: butter,
      productIds: [butter, margarine],
      either: true,
    });
    expect(await db.productSplit.findFirstOrThrow()).toMatchObject({ judge: "ai", joiner: "or" });
  });

  // A part's name may be a key the product took over in a merge; the keys go first, so the part is its own product.
  it("LST-12: makes a part afresh when its name was one of the product's own keys", async () => {
    const both = await product("salt and pepper");
    await db.productKey.create({ data: { key: "salt", productId: both } });

    const parts = await db.$transaction((tx) =>
      splitProductIn(tx, "system", both, { parts: ["salt", "pepper"], joiner: "and" }),
    );

    expect(parts).toHaveLength(2);
    expect(parts).not.toContain(both);
    expect(await db.productKey.findUniqueOrThrow({ where: { key: "salt" } })).toMatchObject({
      productId: parts[0],
    });
  });
});
