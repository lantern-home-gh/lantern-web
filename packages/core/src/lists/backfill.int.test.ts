// backfill.int.test.ts: the default_grocery_list migration gives a household that existed before lists its Grocery
// list, once. The E2E stack migrates before setup creates a household, so only this test runs it against one.

import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { getDb } from "../db";

const db = getDb();
const migrations = join(import.meta.dirname, "..", "..", "prisma", "migrations");

afterAll(async () => {
  await db.$disconnect();
});

/**
 * The migration's own SQL, found by its name's ending, as #218's procedure names it.
 *
 * @returns The statement.
 */
function backfill(): string {
  const folders = readdirSync(migrations).filter((name) => name.endsWith("_default_grocery_list"));
  expect(folders).toHaveLength(1);
  return readFileSync(join(migrations, folders[0] ?? "", "migration.sql"), "utf8");
}

describe("the default_grocery_list migration", () => {
  it("LST-1: adds nothing without a household, one Grocery list to an existing one, and nothing the second time", async () => {
    const sql = backfill();
    await db.$executeRawUnsafe(sql);
    expect(await db.list.count()).toBe(0);

    await db.household.create({
      data: { name: "The Does", timezone: "Europe/London", locale: "en-GB" },
    });
    await db.$executeRawUnsafe(sql);
    const lists = await db.list.findMany();
    expect(lists).toHaveLength(1);
    expect(lists[0]).toMatchObject({
      name: "Grocery",
      type: "grocery",
      isDefaultGrocery: true,
      color: "lime",
    });
    expect(lists[0]?.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7/);

    await db.$executeRawUnsafe(sql);
    expect(await db.list.count()).toBe(1);
  });
});
