// migration.int.test.ts: the budget_merchants migration's data step, moving payee rules into merchants, and what the
// move decided kept in the audit log.

// The same pattern from several adults becomes one merchant under the earliest rule's category, and each adult's split
// becomes their preference.

// The migrated database has no budget_rule table any more, so the test makes it again from its own migration, adds
// rules, runs the data step between its markers, and drops the table after.

process.env.APP_BASE_URL = "http://localhost:3000";
process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";

import { readFileSync } from "node:fs";
import { getDb } from "@app/core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { seedHousehold, type Seed } from "../../members/test-support";

const MIGRATIONS = new URL(
  "../../../../../../../../packages/core/prisma/migrations/",
  import.meta.url,
);

const db = getDb();
let seed: Seed;

/**
 * A migration's statements, one at a time, as Prisma's client runs them.
 *
 * @param sql - The SQL.
 * @returns Its statements, comments and blanks left out.
 */
function statements(sql: string): string[] {
  return sql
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

/**
 * The data step of the merchants migration: what lies between its markers.
 *
 * @returns Its statements.
 */
function dataStep(): string[] {
  const sql = readFileSync(
    new URL("20261115011930_budget_merchants/migration.sql", MIGRATIONS),
    "utf8",
  );
  const start = sql.indexOf("-- data: begin");
  const end = sql.indexOf("-- data: end");
  return statements(sql.slice(start, end));
}

beforeAll(async () => {
  seed = await seedHousehold();
  for (const statement of statements(
    readFileSync(new URL("20261106160258_budget_rules/migration.sql", MIGRATIONS), "utf8"),
  )) {
    await db.$executeRawUnsafe(statement);
  }
});

afterAll(async () => {
  await db.$executeRawUnsafe('DROP TABLE IF EXISTS "budget_rule"');
  await db.$executeRawUnsafe('DROP TYPE IF EXISTS "budget_rule_match"');
  await db.$disconnect();
});

describe("moving payee rules into merchants", () => {
  it("BUD-9: makes a merchant per pattern, the earliest rule's category, each adult's split, and the audit", async () => {
    const category = async (name: string, archived = false) =>
      (
        await db.budgetCategory.create({
          data: { kind: "expense", name, archivedAt: archived ? new Date() : null },
        })
      ).id;
    const groceries = await category("Groceries");
    const shopping = await category("Shopping");
    const gone = await category("Gone", true);
    const sam = seed.ids.adult;
    const jo = seed.ids.admin;
    const rule = async (
      memberId: string,
      pattern: string,
      categoryId: string,
      sortOrder: number,
      minute: number,
      more: { matchType?: "contains" | "regex"; shares?: object } = {},
    ) =>
      db.$executeRawUnsafe(
        `INSERT INTO "budget_rule" ("id", "member_id", "pattern", "match_type", "category_id", "shares", "sort_order",
          "created_at", "updated_at")
        VALUES (uuidv7(), $1::uuid, $2, $3::"budget_rule_match", $4::uuid, $5::jsonb, $6, $7::timestamptz, now())`,
        memberId,
        pattern,
        more.matchType ?? "contains",
        categoryId,
        more.shares === undefined ? null : JSON.stringify(more.shares),
        sortOrder,
        `2031-03-01T09:${String(minute).padStart(2, "0")}:00Z`,
      );
    // Sam's "TESCO" and Jo's " tesco " are one pattern; Sam's came first, so its category wins.
    await rule(sam, "TESCO", groceries, 0, 1, {
      shares: { mode: "equal", others: [{ memberId: jo }] },
    });
    await rule(jo, " tesco ", shopping, 1, 2, {
      shares: { mode: "percent", others: [{ memberId: sam, percent: 40 }] },
    });
    // Sam's earlier, shorter "TESCO" shadowed this one; now the longer pattern wins its lines.
    await rule(sam, "tesco express", shopping, 1, 3);
    await rule(jo, "^AMZN.*", groceries, 0, 4, { matchType: "regex" });
    // Under an archived category, which it matched nothing under: no proportions.
    await rule(sam, "old shop", gone, 2, 5);

    // One connection, as the migration has, since the step's working tables are temporary.
    await db.$transaction(async (tx) => {
      for (const statement of dataStep()) await tx.$executeRawUnsafe(statement);
    });

    const merchants = await db.budgetMerchant.findMany({
      include: { aliases: true, parts: true, preferences: true },
      orderBy: { name: "asc" },
    });
    expect(merchants.map((merchant) => merchant.name)).toEqual([
      "AMZN",
      "Old Shop",
      "Tesco",
      "Tesco Express",
    ]);
    const byName = new Map(merchants.map((merchant) => [merchant.name, merchant]));
    const tesco = byName.get("Tesco");
    expect(tesco?.nameKey).toBe("tesco");
    expect(tesco?.aliases).toMatchObject([
      { kind: "contains", pattern: "TESCO", rank: 0, learned: false, addedByMemberId: sam },
    ]);
    expect(tesco?.parts).toMatchObject([{ categoryId: groceries, share: 10_000 }]);
    expect(
      Object.fromEntries(
        (tesco?.preferences ?? []).map((preference) => [preference.memberId, preference.split]),
      ),
    ).toEqual({
      [sam]: { mode: "equal", others: [{ memberId: jo }] },
      [jo]: { mode: "percent", others: [{ memberId: sam, percent: 40 }] },
    });
    expect(byName.get("Tesco Express")?.parts).toMatchObject([{ categoryId: shopping }]);
    expect(byName.get("AMZN")?.aliases).toMatchObject([{ kind: "regex", pattern: "^AMZN.*" }]);
    expect(byName.get("Old Shop")?.parts).toEqual([]);
    const audits = new Map(
      (await db.auditLog.findMany({ where: { action: "budget.merchant.migrate" } })).map(
        (audit) => [audit.entityId, audit.diff],
      ),
    );
    expect(audits.get(tesco?.id ?? "")).toMatchObject({ otherCategories: [shopping] });
    expect(audits.get(byName.get("Tesco Express")?.id ?? "")).toMatchObject({
      shadowedBy: ["TESCO"],
    });
  });
});
