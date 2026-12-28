// stray-cups.int.test.ts: the repair of products and recipe lines the parser named with a stray "c." (#1330).

// A household whose recipe said "4 c. chicken broth" and "2 c. low-sodium chicken broth" before the parser read "c."
// as a cup: the first stray merges into the Chicken broth it duplicates, the second is renamed, the recipe's lines
// are read again with their cups and keep their products, and a second run changes nothing.

import { productKey, type Ingredient } from "@app/shared";
import { afterAll, describe, expect, it } from "vitest";
import { getDb } from "../db";
import { repairStrayCups } from "./stray-cups";

const db = getDb();

afterAll(async () => {
  await db.$disconnect();
});

/**
 * A product as it was stored, with the key its name gave it.
 *
 * @param name - Its name.
 * @returns Its id.
 */
async function product(name: string): Promise<string> {
  const { id } = await db.product.create({
    data: { name, category: "pantry", keys: { create: { key: productKey(name) } } },
  });
  return id;
}

/**
 * A recipe line as the old parser read it: no unit, the "c." in the name.
 *
 * @param text - The line.
 * @param qty - Its quantity.
 * @param name - The name the old parser gave it.
 * @param productId - Its product.
 * @returns The stored line.
 */
function oldLine(text: string, qty: number, name: string, productId: string): Ingredient {
  return { text, qty, qtyMax: null, unit: null, name, note: null, section: null, productId };
}

describe("repairStrayCups", () => {
  it("LST-10: merges a stray into its twin, renames one without, and reads the recipe's lines again", async () => {
    await db.household.create({
      data: { name: "The Rivera Family", timezone: "America/New_York" },
    });
    const broth = await product("Chicken broth");
    const strayBroth = await product("c. chicken broth");
    const strayLow = await product("c. low-sodium chicken broth");
    const cucumber = await product("Cucumber");
    const { id: listId } = await db.list.create({
      data: { name: "Grocery", type: "grocery", color: "lime", icon: "🛒", sortOrder: 0 },
    });
    await db.listItem.create({
      data: { listId, text: "c. chicken broth", productId: strayBroth, sortOrder: 0 },
    });
    const { id: recipeId } = await db.recipe.create({
      data: {
        title: "Soup",
        servings: 4,
        ingredients: [
          oldLine("4 c. chicken broth", 4, "c. chicken broth", strayBroth),
          oldLine("2 c. low-sodium chicken broth", 2, "c. low-sodium chicken broth", strayLow),
          oldLine("1 cucumber", 1, "cucumber", cucumber),
        ] as object[],
      },
    });

    expect(await repairStrayCups(db)).toEqual({ merged: 1, renamed: 1, recipes: 1 });

    // The stray broth is gone into Chicken broth, its item and its old name with it.
    expect(
      (await db.product.findUniqueOrThrow({ where: { id: strayBroth } })).deletedAt,
    ).not.toBeNull();
    const item = await db.listItem.findFirstOrThrow({ where: { listId } });
    expect(item.productId).toBe(broth);
    const oldKey = await db.productKey.findUniqueOrThrow({
      where: { key: productKey("c. chicken broth") },
    });
    expect(oldKey.productId).toBe(broth);
    // The low-sodium one had no twin: renamed, and found by both names.
    const low = await db.product.findUniqueOrThrow({
      where: { id: strayLow },
      include: { keys: true },
    });
    expect(low.name).toBe("low-sodium chicken broth");
    expect(low.keys.map((key) => key.key).sort()).toEqual(
      [productKey("c. low-sodium chicken broth"), productKey("low-sodium chicken broth")].sort(),
    );
    // The recipe's lines have their cups and their products; the cucumber's line is as it was.
    const recipe = await db.recipe.findUniqueOrThrow({ where: { id: recipeId } });
    const lines = recipe.ingredients as Ingredient[];
    expect(lines.map((line) => [line.qty, line.unit, line.name, line.productId])).toEqual([
      [4, "cup", "chicken broth", broth],
      [2, "cup", "low-sodium chicken broth", strayLow],
      [1, null, "cucumber", cucumber],
    ]);
    // Both changes are Lantern's own in the audit log.
    const audits = await db.auditLog.findMany({ where: { actor: "system" } });
    expect(audits.map((audit) => audit.action).sort()).toEqual(["product.merge", "product.update"]);

    // Nothing left to repair.
    expect(await repairStrayCups(db)).toEqual({ merged: 0, renamed: 0, recipes: 0 });
  });

  it("LST-10: leaves names that only start with a c alone", async () => {
    const id = await product("Cucumber spears");
    const other = await product("C-shaped pasta");
    expect(await repairStrayCups(db)).toEqual({ merged: 0, renamed: 0, recipes: 0 });
    expect((await db.product.findUniqueOrThrow({ where: { id } })).name).toBe("Cucumber spears");
    expect((await db.product.findUniqueOrThrow({ where: { id: other } })).name).toBe(
      "C-shaped pasta",
    );
  });
});
