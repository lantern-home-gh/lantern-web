// split-checks.int.test.ts: the look for names that are several things: sure ones split, proposed ones listed once,
// names kept whole left alone, names split before split again, and the duplicates check running it first.

import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { getDb } from "../db";
import { NotFoundError } from "../errors";
import type { Principal } from "../principal";
import { checkForDuplicates } from "./duplicate-checks";
import { updateProduct } from "./products";
import { decideProductSplit, findSplitProducts, listProductSplits } from "./split-checks";

const db = getDb();
let adult: Principal = { kind: "anonymous" };

/**
 * Makes a product with its name as its key.
 *
 * @param name - Its name.
 * @returns Its id.
 */
async function product(name: string): Promise<string> {
  return (await db.product.create({ data: { name, keys: { create: { key: name } } } })).id;
}

/**
 * The live products' names, sorted.
 *
 * @returns The names.
 */
async function live(): Promise<string[]> {
  const rows = await db.product.findMany({ where: { deletedAt: null }, select: { name: true } });
  return rows.map((row) => row.name).sort();
}

beforeEach(async () => {
  await db.productSplit.deleteMany();
  await db.productPair.deleteMany();
  await db.listItem.deleteMany();
  await db.productKey.deleteMany();
  await db.product.deleteMany();
  await db.duplicateCheck.deleteMany();
  await db.aiProvider.deleteMany();
  await db.member.deleteMany();
  const sam = await db.member.create({ data: { name: "Sam", color: "mint", role: "adult" } });
  adult = { kind: "user", userId: "user-sam", memberId: sam.id, role: "adult" };
});

afterAll(async () => {
  await db.$disconnect();
});

describe("findSplitProducts", () => {
  it("LST-12: splits a sure name, lists a proposed one once, and leaves one kept whole", async () => {
    await product("salt and freshly ground black pepper");
    await product("chicken and dumpling");
    await product("rice and lentils");
    await db.productSplit.create({
      data: {
        key: "rice and lentil",
        parts: ["rice", "lentils"],
        joiner: "and",
        status: "kept",
        judge: "rules",
      },
    });

    expect(await findSplitProducts(db)).toEqual({ split: 1, flagged: 1 });
    expect(await live()).toEqual([
      "chicken and dumpling",
      "freshly ground black pepper",
      "rice and lentils",
      "salt",
    ]);
    expect(
      await db.productSplit.findUniqueOrThrow({ where: { key: "chicken and dumpling" } }),
    ).toMatchObject({ parts: ["chicken", "dumpling"], status: "open", judge: "rules" });

    // A second look lists nothing new.
    expect(await findSplitProducts(db)).toEqual({ split: 0, flagged: 0 });
  });

  // A name an adult split before splits wherever it turns up since, even when the rules couldn't.
  it("LST-12: splits a name split before, as it was split", async () => {
    await db.productSplit.create({
      data: {
        key: "chicken and dumpling",
        parts: ["chicken", "dumplings"],
        joiner: "and",
        status: "split",
        judge: "rules",
      },
    });
    await product("chicken and dumpling");
    expect(await findSplitProducts(db)).toEqual({ split: 1, flagged: 0 });
    expect(await live()).toEqual(["chicken", "dumplings"]);
  });

  it("LST-12: looks only at the products named", async () => {
    await product("salt and pepper");
    const other = await product("butter or margarine");
    expect(await findSplitProducts(db, { onlyWith: [other] })).toEqual({ split: 1, flagged: 0 });
    expect(await live()).toEqual(["butter", "margarine", "salt and pepper"]);
  });
});

describe("a proposed name after a rename", () => {
  /**
   * Lists "chicken and dumpling" under Possibly two things.
   *
   * @returns The product and its proposal's id.
   */
  async function proposed(): Promise<{ id: string; productId: string }> {
    const productId = await product("chicken and dumpling");
    await findSplitProducts(db);
    const row = await db.productSplit.findUniqueOrThrow({ where: { key: "chicken and dumpling" } });
    return { id: row.id, productId };
  }

  // The parts were read from the old name; splitting by them would also record the verdict under the new one.
  it("LST-12: a rename takes the proposal away, so it can't be split or kept", async () => {
    const { id, productId } = await proposed();
    await updateProduct(db, adult, productId, { name: "Chicken stew" });
    expect(await db.productSplit.count()).toBe(0);
    await expect(decideProductSplit(db, adult, id, "split")).rejects.toBeInstanceOf(NotFoundError);
    expect(await live()).toEqual(["Chicken stew"]);
  });

  // A proposal left from before renames deleted them: hidden, and refused if decided from a page shown earlier.
  it("LST-12: a stale proposal for a renamed product is neither listed nor applied", async () => {
    const { id, productId } = await proposed();
    await db.product.update({ where: { id: productId }, data: { name: "Chicken stew" } });
    expect(await listProductSplits(db, adult)).toEqual([]);
    await expect(decideProductSplit(db, adult, id, "split")).rejects.toBeInstanceOf(NotFoundError);
    await expect(decideProductSplit(db, adult, id, "keep")).rejects.toBeInstanceOf(NotFoundError);
    expect(await live()).toEqual(["Chicken stew"]);
    expect(await db.productSplit.findUniqueOrThrow({ where: { id } })).toMatchObject({
      status: "open",
    });
    expect(await db.productSplit.count({ where: { key: "chicken stew" } })).toBe(0);
  });

  it("LST-12: a rename that keeps the name's key keeps its proposal, which still splits", async () => {
    const { id, productId } = await proposed();
    await updateProduct(db, adult, productId, { name: "Chicken and dumplings" });
    expect(await db.productSplit.count()).toBe(1);
    await decideProductSplit(db, adult, id, "split");
    expect(await live()).toEqual(["chicken", "dumpling"]);
  });
});

describe("checkForDuplicates", () => {
  it("LST-12: splits names before looking for duplicates, with AI off", async () => {
    await product("salt and pepper");
    const run = await checkForDuplicates(db, { full: true });
    expect(run).toMatchObject({ split: 1, judged: 0 });
    expect(await live()).toEqual(["pepper", "salt"]);
  });
});
