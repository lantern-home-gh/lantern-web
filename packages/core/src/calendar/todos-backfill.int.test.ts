// todos-backfill.int.test.ts: the todos_calendar migration gives a household that existed before the overlay its To-dos
// calendar, shown, once.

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
 * The migration's own SQL, from the one folder ending `_todos_calendar`, not the `_todos_calendar_kind` before it.
 *
 * @returns The statement.
 */
function backfill(): string {
  const folders = readdirSync(migrations).filter((name) => name.endsWith("_todos_calendar"));
  expect(folders).toHaveLength(1);
  return readFileSync(join(migrations, folders[0] ?? "", "migration.sql"), "utf8");
}

describe("the To-dos calendar backfill", () => {
  it("LST-8: adds nothing without a household, one shown To-dos calendar to one, and nothing the second time", async () => {
    const sql = backfill();
    await db.$executeRawUnsafe(sql);
    expect(await db.calendar.count({ where: { kind: "todos" } })).toBe(0);

    await db.household.create({
      data: { name: "The Does", timezone: "Europe/London", locale: "en-GB" },
    });
    await db.$executeRawUnsafe(sql);
    const calendars = await db.calendar.findMany({ where: { kind: "todos" } });
    expect(calendars.map((calendar) => [calendar.name, calendar.visible, calendar.color])).toEqual([
      ["To-dos", true, "sky"],
    ]);
    expect(calendars[0]?.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7/);

    await db.$executeRawUnsafe(sql);
    expect(await db.calendar.count({ where: { kind: "todos" } })).toBe(1);
  });
});
