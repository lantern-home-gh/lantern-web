// imports.int.test.ts: bank statements imported against a real Postgres: fixture files imported and again, a line
// deleted on purpose kept out, a line in several categories, and an import undone whole.

import { readFileSync } from "node:fs";
import {
  lineOccurrences,
  readCsv,
  readStatement,
  Temporal,
  type BudgetImportLine,
  type NewBudgetImport,
  type StatementMapping,
} from "@app/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getDb } from "../db";
import { NotFoundError, ValidationFailedError } from "../errors";
import type { Principal } from "../principal";
import { createImport, listImports, undoImport } from "./imports";

const db = getDb();
let sam: Principal = { kind: "anonymous" };
let jo: Principal = { kind: "anonymous" };
const ids = { sam: "", jo: "", groceries: "", household: "", salary: "" };

const UK: StatementMapping = {
  headerRow: 0,
  date: 0,
  dateFormat: "DD/MM/YYYY",
  payee: 2,
  note: null,
  amount: { kind: "columns", debit: 3, credit: 4 },
  decimal: ".",
};

const US: StatementMapping = {
  headerRow: 0,
  date: 1,
  dateFormat: "MM/DD/YYYY",
  payee: 2,
  note: null,
  amount: { kind: "signed", column: 3, spending: "negative" },
  decimal: ".",
};

const EU: StatementMapping = {
  headerRow: 3,
  date: 0,
  dateFormat: "DD.MM.YYYY",
  payee: 3,
  note: 4,
  amount: { kind: "signed", column: 5, spending: "negative" },
  decimal: ",",
};

/**
 * A fixture's lines as the import screen sends them: every line, money in filed as salary and money out as
 * groceries, each with its place among the identical lines in the file.
 *
 * @param name - The fixture's file name.
 * @param mapping - Its account's mapping.
 * @returns The lines.
 * @throws Error when the fixture doesn't read.
 */
function linesOf(name: string, mapping: StatementMapping): BudgetImportLine[] {
  const file = readCsv(readFileSync(new URL(`./fixtures/${name}`, import.meta.url)));
  if (!file.ok) throw new Error(`${name}: ${file.code}`);
  const { lines } = readStatement(file.rows, mapping, "GBP");
  const places = lineOccurrences(lines);
  return lines.map((line, index) => ({
    date: line.date,
    amount: Number(line.amount),
    payee: line.payee === "" ? null : line.payee,
    note: line.note,
    occurrence: places[index] ?? 0,
    categoryId: line.amount > 0n ? ids.salary : ids.groceries,
    merchantId: null,
  }));
}

/**
 * An import of a whole fixture into the account named after it, unless another is given.
 *
 * @param name - The fixture's file name.
 * @param mapping - Its account's mapping.
 * @param account - The account; by default, one named after the file.
 * @returns The import's body.
 */
function importOf(
  name: string,
  mapping: StatementMapping,
  account: NewBudgetImport["account"] = { name },
): NewBudgetImport {
  return { account, mapping, fileName: name, lines: linesOf(name, mapping) };
}

/**
 * How many live transactions an import added.
 *
 * @param importId - The import.
 * @returns The count.
 */
function entriesOf(importId: string): Promise<number> {
  return db.budgetEntry.count({ where: { importId, deletedAt: null } });
}

beforeAll(async () => {
  await db.household.create({
    data: {
      name: "Rivera",
      timezone: "Europe/London",
      settings: { budget: true, budgetCurrency: "GBP" },
    },
  });
  ids.sam = (await db.member.create({ data: { name: "Sam", color: "mint", role: "adult" } })).id;
  ids.jo = (await db.member.create({ data: { name: "Jo", color: "sky", role: "admin" } })).id;
  ids.groceries = (
    await db.budgetCategory.create({ data: { kind: "expense", name: "Groceries" } })
  ).id;
  ids.household = (
    await db.budgetCategory.create({ data: { kind: "expense", name: "Household" } })
  ).id;
  ids.salary = (await db.budgetCategory.create({ data: { kind: "income", name: "Salary" } })).id;
  sam = { kind: "user", userId: "user-sam", memberId: ids.sam, role: "adult" };
  jo = { kind: "user", userId: "user-jo", memberId: ids.jo, role: "admin" };
});

afterAll(async () => {
  await db.$disconnect();
});

describe("createImport", () => {
  it.each([
    ["uk-bank.csv", UK, 9],
    ["us-bank.csv", US, 7],
    ["eu-bank.csv", EU, 6],
  ] as const)(
    "BUD-7: imports %s as csv transactions, and importing it again adds nothing",
    async (name, mapping, count) => {
      const first = await createImport(db, sam, importOf(name, mapping));
      expect(first.import).toMatchObject({
        fileName: name,
        added: count,
        skipped: 0,
        undoneAt: null,
      });
      expect(first.account).toMatchObject({ name, mapping });
      expect(await entriesOf(first.import.id)).toBe(count);
      const again = await createImport(db, sam, importOf(name, mapping, { id: first.account.id }));
      expect(again.import).toMatchObject({ added: 0, skipped: count });
      expect(again.account.id).toBe(first.account.id);
    },
  );

  it("BUD-7: stores spending positive under an expense category and income positive under an income one", async () => {
    // A transaction's amount is in its category's direction, not the statement's (#1601).
    const tax = await db.budgetEntry.findFirstOrThrow({
      where: { payee: "CITY COUNCIL TAX" },
      include: { shares: true },
    });
    expect(tax.amount).toBe(14_200n);
    expect(tax.shares.map((share) => share.amount)).toEqual([14_200n]);
    const salary = await db.budgetEntry.findFirstOrThrow({ where: { payee: "MUSTER LTD SALARY" } });
    expect(salary.amount).toBe(215_000n);
    // Money in filed under an expense category is a refund, which takes off its spending.
    const refund = linesOf("us-bank.csv", US).find(
      (line) => line.payee === "REFUND GREENLEAF MARKET",
    );
    if (refund === undefined) throw new Error("The US fixture has a refund.");
    const { import: made } = await createImport(db, sam, {
      account: { name: "Refunds" },
      mapping: US,
      fileName: "refund.csv",
      lines: [{ ...refund, categoryId: ids.groceries }],
    });
    const stored = await db.budgetEntry.findFirstOrThrow({ where: { importId: made.id } });
    expect(stored.amount).toBe(-1_299n);
  });

  it("BUD-7: keeps both of two identical lines on one day, filed in the importer's budget", async () => {
    const rows = await db.budgetEntry.findMany({
      where: { payee: "CORNER GROCER 0412", date: new Date("2026-10-10") },
      include: { shares: true },
    });
    expect(rows).toHaveLength(2);
    expect(rows.every((row) => row.source === "csv" && row.paidByMemberId === ids.sam)).toBe(true);
    expect(rows.flatMap((row) => row.shares.map((share) => share.categoryId))).toEqual([
      ids.groceries,
      ids.groceries,
    ]);
  });

  it("BUD-7: keeps a line deleted on purpose out of the next import", async () => {
    const tax = await db.budgetEntry.findFirstOrThrow({ where: { payee: "CITY COUNCIL TAX" } });
    await db.budgetEntry.update({ where: { id: tax.id }, data: { deletedAt: new Date() } });
    const { accounts } = await listImports(db, sam);
    const account = accounts.find((candidate) => candidate.name === "uk-bank.csv");
    const again = await createImport(
      db,
      sam,
      importOf("uk-bank.csv", UK, { id: account?.id ?? "" }),
    );
    expect(again.import).toMatchObject({ added: 0, skipped: 9 });
  });

  it("BUD-7: refuses an account that isn't the caller's", async () => {
    const { accounts } = await listImports(db, sam);
    await expect(
      createImport(db, jo, importOf("us-bank.csv", US, { id: accounts[0]?.id ?? "" })),
    ).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe("a line in several categories", () => {
  const line = (parts: BudgetImportLine["parts"], amount = -10_000): BudgetImportLine => ({
    date: Temporal.PlainDate.from("2026-10-20"),
    amount,
    payee: "COSTCO WHSE 0456",
    note: null,
    occurrence: 0,
    categoryId: ids.groceries,
    merchantId: null,
    parts,
  });
  const send = (parts: BudgetImportLine["parts"], amount?: number) =>
    createImport(db, sam, {
      account: { name: "Parts" },
      mapping: UK,
      fileName: "costco.csv",
      lines: [line(parts, amount)],
    });

  // SPEC BUD-9's acceptance: a Costco bill of 200 at 80% and 20%, its grocery part split equally.
  it("BUD-9: files a line as one bill whose parts are its merchant's proportions, each with its own split", async () => {
    const { import: made } = await send(
      [
        {
          categoryId: ids.groceries,
          amount: -16_000,
          split: [
            { memberId: ids.sam, amount: 8000 },
            { memberId: ids.jo, amount: 8000 },
          ],
        },
        { categoryId: ids.household, amount: -4000 },
      ],
      -20_000,
    );
    const stored = await db.budgetEntry.findFirstOrThrow({
      where: { importId: made.id },
      include: { parts: { orderBy: { position: "asc" }, include: { shares: true } } },
    });
    expect(stored.amount).toBe(20_000n);
    expect(stored.parts.map((part) => [part.categoryId, part.amount])).toEqual([
      [ids.groceries, 16_000n],
      [ids.household, 4000n],
    ]);
    const [grocery, household] = stored.parts;
    const sharesOf = (part: typeof grocery) =>
      (part?.shares ?? []).map((share) => [share.memberId, share.amount]);
    expect(sharesOf(grocery)).toHaveLength(2);
    expect(sharesOf(grocery)).toEqual(
      expect.arrayContaining([
        [ids.sam, 8000n],
        [ids.jo, 8000n],
      ]),
    );
    expect(sharesOf(household)).toEqual([[ids.sam, 4000n]]);
  });

  it("BUD-9: refuses parts not adding up to the line, and spending beside income", async () => {
    await expect(
      send([
        { categoryId: ids.groceries, amount: -8000 },
        { categoryId: ids.household, amount: -1000 },
      ]),
    ).rejects.toMatchObject({ code: "parts_total" });
    await expect(
      send([
        { categoryId: ids.groceries, amount: -8000 },
        { categoryId: ids.salary, amount: -2000 },
      ]),
    ).rejects.toBeInstanceOf(ValidationFailedError);
  });
});

describe("undoImport", () => {
  it("BUD-7: removes an import whole, split shares too, and its lines import again", async () => {
    const body = importOf("us-bank.csv", US, { name: "Joint" });
    // The groceries split with Jo: 48.17 out, 24.09 Sam's and 24.08 Jo's.
    body.lines = body.lines.map((line) =>
      line.payee === "GREENLEAF MARKET #118"
        ? {
            ...line,
            split: [
              { memberId: ids.sam, amount: 2_409 },
              { memberId: ids.jo, amount: 2_408 },
            ],
          }
        : line,
    );
    const { import: made } = await createImport(db, sam, body);
    // Jo's shares from this import alone: other tests leave theirs.
    const josShares = () =>
      db.budgetShare.count({ where: { memberId: ids.jo, entry: { importId: made.id } } });
    expect(await josShares()).toBe(1);
    await undoImport(db, sam, made.id);
    expect(await db.budgetEntry.count({ where: { importId: made.id } })).toBe(0);
    expect(await josShares()).toBe(0);
    const { imports } = await listImports(db, sam);
    expect(imports.find((candidate) => candidate.id === made.id)?.undoneAt).not.toBeNull();
    // A second undo changes nothing, and the file imports again in full.
    await undoImport(db, sam, made.id);
    const again = await createImport(db, sam, importOf("us-bank.csv", US, { name: "Joint" }));
    expect(again.import).toMatchObject({ added: 7, skipped: 0 });
  });

  it("BUD-7: refuses someone else's import", async () => {
    const { imports } = await listImports(db, sam);
    await expect(undoImport(db, jo, imports[0]?.id ?? "")).rejects.toBeInstanceOf(NotFoundError);
  });
});
