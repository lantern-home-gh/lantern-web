// backfill.int.test.ts: the meal_slots migration's CHECK holds, and the default_meal_slots migration gives a household
// that existed before meals its four slots, once.

// The E2E stack migrates before setup creates a household, so only this test runs the backfill against one.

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
  const folders = readdirSync(migrations).filter((name) => name.endsWith("_default_meal_slots"));
  expect(folders).toHaveLength(1);
  return readFileSync(join(migrations, folders[0] ?? "", "migration.sql"), "utf8");
}

describe("meal slots in the database", () => {
  it("MEAL-1: refuses a slot the household added without a name", async () => {
    await expect(
      db.mealSlot.create({ data: { kind: "other", color: "mint", sortOrder: 9 } }),
    ).rejects.toThrow(/meal_slot_name_check/);
    await db.mealSlot.create({ data: { kind: "dinner", color: "coral", sortOrder: 9 } });
    await db.mealSlot.deleteMany();
  });

  it("MEAL-1: the backfill adds nothing without a household, four slots to one, and nothing the second time", async () => {
    const sql = backfill();
    await db.$executeRawUnsafe(sql);
    expect(await db.mealSlot.count()).toBe(0);

    await db.household.create({
      data: { name: "The Does", timezone: "Europe/London", locale: "en-GB" },
    });
    await db.$executeRawUnsafe(sql);
    const slots = await db.mealSlot.findMany({ orderBy: { sortOrder: "asc" } });
    expect(slots.map((slot) => [slot.kind, slot.name, slot.sortOrder, slot.visible])).toEqual([
      ["breakfast", null, 0, true],
      ["lunch", null, 1, true],
      ["dinner", null, 2, true],
      ["snack", null, 3, true],
    ]);
    for (const slot of slots) expect(slot.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7/);

    await db.$executeRawUnsafe(sql);
    expect(await db.mealSlot.count()).toBe(4);
  });
});
