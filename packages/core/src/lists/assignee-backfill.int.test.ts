// assignee-backfill.int.test.ts: the list_item_assignees migration moves every item's one person from the old
// list_item.assignee_id column into the list_item_assignee join.

// The database here is already migrated, so the column is gone: the test puts it back, fills it as an older install
// would have, and runs the migration's own INSERT statement, read from its file, against it.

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
 * The migration's statement that moves the people, found by its name's ending and its target table.
 *
 * @returns The statement.
 */
function moveStatement(): string {
  const folders = readdirSync(migrations).filter((name) => name.endsWith("_list_item_assignees"));
  expect(folders).toHaveLength(1);
  const sql = readFileSync(join(migrations, folders[0] ?? "", "migration.sql"), "utf8");
  const statements = sql
    .split(";")
    .map((statement) =>
      statement
        .split("\n")
        .filter((line) => !line.startsWith("--"))
        .join("\n")
        .trim(),
    )
    .filter((statement) => statement.startsWith('INSERT INTO "list_item_assignee"'));
  expect(statements).toHaveLength(1);
  return statements[0] ?? "";
}

describe("the list_item_assignees migration", () => {
  it("LST-8: moves each item's one person into the join, deleted items' and deactivated members' too", async () => {
    const sam = await db.member.create({ data: { name: "Sam", color: "mint", role: "adult" } });
    const kit = await db.member.create({
      data: { name: "Kit", color: "sky", role: "child", active: false },
    });
    const list = await db.list.create({
      data: { name: "Jobs", color: "teal", icon: "✅", type: "todo", sortOrder: 0 },
    });
    const item = (text: string, sortOrder: number, deleted = false) =>
      db.listItem.create({
        data: { listId: list.id, text, sortOrder, deletedAt: deleted ? new Date() : null },
      });
    const mow = await item("Mow the lawn", 0);
    const fish = await item("Feed the fish", 1);
    const gone = await item("Old job", 2, true);
    const nobody = await item("Someday", 3);

    await db.$executeRawUnsafe(`ALTER TABLE "list_item" ADD COLUMN "assignee_id" UUID`);
    try {
      for (const [id, memberId] of [
        [mow.id, sam.id],
        [fish.id, kit.id],
        [gone.id, sam.id],
      ] as const) {
        await db.$executeRaw`
          UPDATE "list_item" SET "assignee_id" = ${memberId}::uuid WHERE "id" = ${id}::uuid`;
      }
      await db.$executeRawUnsafe(moveStatement());
    } finally {
      await db.$executeRawUnsafe(`ALTER TABLE "list_item" DROP COLUMN "assignee_id"`);
    }

    const rows = await db.listItemAssignee.findMany({
      select: { listItemId: true, memberId: true },
    });
    expect(rows).toHaveLength(3);
    expect(rows).toEqual(
      expect.arrayContaining([
        { listItemId: mow.id, memberId: sam.id },
        { listItemId: fish.id, memberId: kit.id },
        { listItemId: gone.id, memberId: sam.id },
      ]),
    );
    expect(rows.some((row) => row.listItemId === nobody.id)).toBe(false);
  });
});
