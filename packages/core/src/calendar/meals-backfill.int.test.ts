// meals-backfill.int.test.ts: the meals_calendar migration gives a household that existed before the overlay its hidden
// Meals calendar, once.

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
 * The migration's own SQL, from the one folder ending `_meals_calendar`, not the `_meals_calendar_kind` before it.
 *
 * @returns The statement.
 */
function backfill(): string {
  const folders = readdirSync(migrations).filter((name) => name.endsWith("_meals_calendar"));
  expect(folders).toHaveLength(1);
  return readFileSync(join(migrations, folders[0] ?? "", "migration.sql"), "utf8");
}

describe("the Meals calendar backfill", () => {
  it("MEAL-5: adds nothing without a household, one hidden Meals calendar to one, and nothing the second time", async () => {
    const sql = backfill();
    await db.$executeRawUnsafe(sql);
    expect(await db.calendar.count({ where: { kind: "meals" } })).toBe(0);

    await db.household.create({
      data: { name: "The Does", timezone: "Europe/London", locale: "en-GB" },
    });
    await db.$executeRawUnsafe(sql);
    const calendars = await db.calendar.findMany({ where: { kind: "meals" } });
    expect(calendars.map((calendar) => [calendar.name, calendar.visible])).toEqual([
      ["Meals", false],
    ]);
    expect(calendars[0]?.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7/);

    await db.$executeRawUnsafe(sql);
    expect(await db.calendar.count({ where: { kind: "meals" } })).toBe(1);
  });
});
