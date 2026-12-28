// migration.int.test.ts: the member_onboarding migration's backfill marks members who had a login done, so people
// already using Lantern never meet the welcome, and leaves the rest at it. Only this test runs it against rows.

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
 * The migration's hand-written backfill, found by the folder's name's ending: its last statement, since the column it
 * fills already exists here.
 *
 * @returns The statement.
 */
function backfill(): string {
  const folders = readdirSync(migrations).filter((name) => name.endsWith("_member_onboarding"));
  expect(folders).toHaveLength(1);
  const sql = readFileSync(join(migrations, folders[0] ?? "", "migration.sql"), "utf8");
  return sql.slice(sql.lastIndexOf("UPDATE"));
}

describe("the member_onboarding migration", () => {
  it("SET-6: marks every member with a login done, and leaves those without one at the welcome", async () => {
    await db.user.create({ data: { id: "user-jo", name: "Jo", email: "jo@example.com" } });
    const jo = await db.member.create({
      data: { name: "Jo", color: "coral", role: "admin", userId: "user-jo" },
    });
    const kit = await db.member.create({ data: { name: "Kit", color: "sky", role: "child" } });
    await db.$executeRawUnsafe(backfill());
    const stage = async (id: string) =>
      (await db.member.findUniqueOrThrow({ where: { id }, select: { onboarding: true } }))
        .onboarding;
    expect(await stage(jo.id)).toBe("done");
    expect(await stage(kit.id)).toBe("welcome");
  });
});
