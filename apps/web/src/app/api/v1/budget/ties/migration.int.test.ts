// migration.int.test.ts: the budget_tie migration's data step: every income's one-to-one tie becomes a row.

// The migrated database has no `pays_back_id`, so the test adds it back in a transaction it rolls back, ties two pairs
// the old way, runs the data step between its markers, and checks the rows it made.

process.env.APP_BASE_URL = "http://localhost:3000";
process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";

import { readFileSync } from "node:fs";
import { getDb } from "@app/core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { seedHousehold, type Seed } from "../../members/test-support";

const MIGRATION = new URL(
  "../../../../../../../../packages/core/prisma/migrations/20261201133810_budget_tie/migration.sql",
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

describe("moving ties into budget_tie", () => {
  it("BUD-10: makes a row for every income's tie, and none for an untied one", async () => {
    const dining = (await db.budgetCategory.create({ data: { kind: "expense", name: "Dining" } }))
      .id;
    const side = (await db.budgetCategory.create({ data: { kind: "income", name: "Side" } })).id;
    const entry = async (amount: bigint, categoryId: string) => {
      const row = await db.budgetEntry.create({
        data: { date: new Date("2031-11-15"), amount, paidByMemberId: seed.ids.admin },
      });
      await db.budgetEntryPart.create({
        data: { entryId: row.id, position: 0, categoryId, amount },
      });
      return row.id;
    };
    const [dinner, lunch, kelly, pat, bonus] = [
      await entry(30_000n, dining),
      await entry(4000n, dining),
      await entry(21_700n, side),
      await entry(4000n, side),
      await entry(5000n, side),
    ];
    const made = await db
      .$transaction(async (tx) => {
        await tx.$executeRawUnsafe(`ALTER TABLE "budget_entry" ADD COLUMN "pays_back_id" UUID`);
        for (const [incomeId, expenseId] of [
          [kelly, dinner],
          [pat, lunch],
        ]) {
          await tx.$executeRawUnsafe(
            'UPDATE "budget_entry" SET "pays_back_id" = $2::uuid WHERE "id" = $1::uuid',
            incomeId,
            expenseId,
          );
        }
        for (const statement of dataStep()) await tx.$executeRawUnsafe(statement);
        const rows = await tx.budgetTie.findMany({ select: { incomeId: true, expenseId: true } });
        throw new Done(JSON.stringify(rows));
      })
      .catch((error: unknown) => {
        if (error instanceof Done) return JSON.parse(error.message) as unknown[];
        throw error;
      });
    expect(made).toHaveLength(2);
    expect(made).toEqual(
      expect.arrayContaining([
        { incomeId: kelly, expenseId: dinner },
        { incomeId: pat, expenseId: lunch },
      ]),
    );
    expect(made).not.toContainEqual(expect.objectContaining({ incomeId: bonus }));
  });
});
