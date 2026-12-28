// parts-migration.int.test.ts: the budget_entry_parts migration's data step: every transaction gets one part, its
// total under the payer's share's category, and every share becomes that part's.

// The migrated database requires a share's part, so the test lets go of that in a transaction it rolls back, writes
// transactions as they were before parts, runs the data step between its markers, and checks what it made.

process.env.APP_BASE_URL = "http://localhost:3000";
process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";

import { readFileSync } from "node:fs";
import { getDb } from "@app/core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { seedHousehold, type Seed } from "../../members/test-support";

const MIGRATION = new URL(
  "../../../../../../../../packages/core/prisma/migrations/20261115020833_budget_entry_parts/migration.sql",
  import.meta.url,
);

const db = getDb();
let seed: Seed;

/** Thrown to roll the test's transaction back once it has checked what it needs. */
class Done extends Error {}

/**
 * The data step's statements, between its markers, comments left out.
 *
 * @returns The statements.
 */
function dataStep(): string[] {
  const sql = readFileSync(MIGRATION, "utf8");
  return sql
    .slice(sql.indexOf("-- data: begin"), sql.indexOf("-- data: end"))
    .split(/;\s*\n/)
    .map((part) =>
      part
        .split("\n")
        .filter((line) => !line.trim().startsWith("--"))
        .join("\n")
        .trim(),
    )
    .filter((part) => part !== "");
}

beforeAll(async () => {
  seed = await seedHousehold();
});

afterAll(async () => {
  await db.$disconnect();
});

describe("giving every transaction a part", () => {
  it("BUD-9: makes one part per transaction, its total under the payer's category, holding every share", async () => {
    const groceries = (
      await db.budgetCategory.create({ data: { kind: "expense", name: "Groceries" } })
    ).id;
    const theirs = (await db.budgetCategory.create({ data: { kind: "expense", name: "Treats" } }))
      .id;
    const jo = seed.ids.admin;
    const sam = seed.ids.adult;
    let checked = false;
    await db
      .$transaction(async (tx) => {
        await tx.$executeRawUnsafe(
          'ALTER TABLE "budget_share" ALTER COLUMN "part_id" DROP NOT NULL',
        );
        const entry = async (amount: number) =>
          (
            await tx.budgetEntry.create({
              data: { date: new Date("2031-03-02"), amount, paidByMemberId: jo },
            })
          ).id;
        const share = (entryId: string, memberId: string, categoryId: string, amount: number) =>
          tx.$executeRawUnsafe(
            `INSERT INTO "budget_share" ("id", "entry_id", "member_id", "category_id", "amount", "added_by_member_id",
              "updated_at")
            VALUES (uuidv7(), $1::uuid, $2::uuid, $3::uuid, $4, $5::uuid, now())`,
            entryId,
            memberId,
            categoryId,
            amount,
            jo,
          );
        // A split: Sam's share filed under Treats, which the part mustn't take; the payer's category is the part's.
        const split = await entry(20_000);
        await share(split, sam, theirs, 10_000);
        await share(split, jo, groceries, 10_000);
        const whole = await entry(4_250);
        await share(whole, jo, groceries, 4_250);

        for (const statement of dataStep()) await tx.$executeRawUnsafe(statement);

        const parts = await tx.budgetEntryPart.findMany({
          where: { entryId: { in: [split, whole] } },
          include: { shares: true },
        });
        expect(parts).toHaveLength(2);
        const byEntry = new Map(parts.map((part) => [part.entryId, part]));
        expect(byEntry.get(split)).toMatchObject({
          position: 0,
          categoryId: groceries,
          amount: 20_000n,
        });
        expect(
          byEntry
            .get(split)
            ?.shares.map((each) => each.categoryId)
            .sort(),
        ).toEqual([groceries, theirs].sort());
        expect(byEntry.get(whole)).toMatchObject({ categoryId: groceries, amount: 4_250n });
        const orphans = await tx.$queryRawUnsafe<{ count: bigint }[]>(
          'SELECT count(*) AS "count" FROM "budget_share" WHERE "part_id" IS NULL',
        );
        expect(orphans[0]?.count).toBe(0n);
        // A second run adds nothing.
        for (const statement of dataStep()) await tx.$executeRawUnsafe(statement);
        expect(await tx.budgetEntryPart.count({ where: { entryId: { in: [split, whole] } } })).toBe(
          2,
        );
        checked = true;
        throw new Done();
      })
      .catch((error: unknown) => {
        if (!(error instanceof Done)) throw error;
      });
    expect(checked).toBe(true);
  });
});
