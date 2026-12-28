// products.int.test.ts: finding or making a product inside another write: two writes adding the same new name at once
// make one product, a name with nothing to key on makes none, and a known name makes no row.

import { afterAll, describe, expect, it } from "vitest";
import { getDb } from "../db";
import { findOrCreateProduct } from "./products";

const db = getDb();

afterAll(async () => {
  await db.$disconnect();
});

describe("findOrCreateProduct", () => {
  // The key's ON CONFLICT path: the second transaction waits for the first, finds the key taken, and drops its row.
  it("LST-5: makes one product when two writes add the same new name at once", async () => {
    const ids = await Promise.all(
      ["Oat milk", "oat milk", "2 l oat milk"].map((text) =>
        db.$transaction(async (tx) => {
          const id = await findOrCreateProduct(tx, text, "dairy_eggs");
          // Hold the transaction a moment, so the others overlap it.
          await tx.$executeRaw`SELECT pg_sleep(0.05)`;
          return id;
        }),
      ),
    );
    expect(new Set(ids).size).toBe(1);
    expect(
      await db.product.count({
        where: { deletedAt: null, name: { in: ["Oat milk", "oat milk"] } },
      }),
    ).toBe(1);
    expect(await db.productKey.findMany({ where: { key: "oat milk" } })).toHaveLength(1);
  });

  it("LST-10: makes nothing for a name with nothing to key on, and no second row for a known one", async () => {
    expect(await db.$transaction((tx) => findOrCreateProduct(tx, "!!!", null))).toBeNull();
    const before = await db.product.count();
    await db.$transaction((tx) => findOrCreateProduct(tx, "OAT MILK", null));
    expect(await db.product.count()).toBe(before);
  });
});
