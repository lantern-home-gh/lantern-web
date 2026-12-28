// todo-backfill.int.test.ts: the default_todo_list migration gives a household from before the To-dos section a To-dos
// list when it has no to-do list, once, after its own lists. Only this test runs it against one.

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
 * The migration's own SQL, found by its name's ending.
 *
 * @returns The statement.
 */
function backfill(): string {
  const folders = readdirSync(migrations).filter((name) => name.endsWith("_default_todo_list"));
  expect(folders).toHaveLength(1);
  return readFileSync(join(migrations, folders[0] ?? "", "migration.sql"), "utf8");
}

/**
 * The household's live to-do lists.
 *
 * @returns Them, in their order.
 */
const todoLists = () =>
  db.list.findMany({ where: { type: "todo", deletedAt: null }, orderBy: { sortOrder: "asc" } });

describe("the default_todo_list migration", () => {
  it("LST-8: adds a To-dos list to a household without a to-do list, after its lists, and nothing the second time", async () => {
    const sql = backfill();
    await db.$executeRawUnsafe(sql);
    expect(await db.list.count()).toBe(0);

    await db.household.create({
      data: { name: "The Does", timezone: "Europe/London", locale: "en-GB" },
    });
    await db.list.create({
      data: {
        name: "Grocery",
        color: "lime",
        icon: "🛒",
        type: "grocery",
        isDefaultGrocery: true,
        sortOrder: 0,
      },
    });
    await db.list.create({
      data: { name: "Lake trip", color: "teal", icon: "🏕️", type: "generic", sortOrder: 4 },
    });
    await db.$executeRawUnsafe(sql);
    const [made, ...more] = await todoLists();
    expect(more).toEqual([]);
    expect(made).toMatchObject({ name: "To-dos", color: "sky", icon: "✅", sortOrder: 5 });
    expect(made?.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7/);

    await db.$executeRawUnsafe(sql);
    expect(await todoLists()).toHaveLength(1);
  });

  it("LST-8: adds none to a household that has a to-do list, and counts a deleted one as none", async () => {
    const sql = backfill();
    await db.list.deleteMany({ where: { type: "todo" } });
    await db.list.create({
      data: { name: "Jobs", color: "coral", icon: "🧹", type: "todo", sortOrder: 2 },
    });
    await db.$executeRawUnsafe(sql);
    expect((await todoLists()).map((list) => list.name)).toEqual(["Jobs"]);

    // Deleted (and so off the To-dos page), it leaves the household with none, and the migration gives it one.
    await db.list.updateMany({ where: { name: "Jobs" }, data: { deletedAt: new Date() } });
    await db.$executeRawUnsafe(sql);
    expect((await todoLists()).map((list) => list.name)).toEqual(["To-dos"]);
  });
});
