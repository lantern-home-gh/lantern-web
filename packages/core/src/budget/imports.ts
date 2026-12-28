// imports.ts: bank statements imported into an adult's budget: the lines chosen from a file added as transactions,
// none twice however often a file is imported, the account's column mapping kept, and an import undone whole.

// The browser reads the file (@app/shared's readCsv and readStatement) and sends the lines chosen, each with its place
// among the identical lines in the file. A line's duplicate key is the SHA-256 of its account, its identity
// (statementLineKey), and that place, unique on budget_entry, so a line imported before is skipped, and so is one
// deleted since, until the purge removes it (BUD-7). One adult's imports run one at a time under their budget's row
// lock, so two tabs importing the same file add it once.

import { createHash } from "node:crypto";
import {
  nowInstant,
  statementLineKey,
  statementMappingSchema,
  type BudgetAccount,
  type BudgetImport,
  type BudgetImportLine,
  type BudgetImportResult,
  type BudgetImportsResponse,
  type NewBudgetImport,
  type StatementLineIdentity,
} from "@app/shared";
import * as z from "zod";
import { recordAudit } from "../audit";
import { publishChange } from "../changes/notify";
import type { Db, Tx } from "../db";
import { fromInstant, fromPlainDate, toInstant } from "../db/dates";
import { NotFoundError, ValidationFailedError } from "../errors";
import type { BudgetCategoryKind, Prisma } from "../generated/prisma/client";
import { uuidv7 } from "../ids";
import type { Principal } from "../principal";
import { budgetMember, ensureOwnBudget } from "./access";
import {
  checkCategory,
  partRows,
  planShares,
  type PlannedPart,
  type PlannedShare,
} from "./entries";
import { checkMerchant, learnAlias } from "./merchant-check";

/** How many past imports the list shows. */
const LISTED_IMPORTS = 50;

/**
 * How long an import's transaction may run. NOTE: a file can hold 10,000 lines, written in two statements, which runs
 * well past Prisma's 5-second default for an interactive transaction on a small server.
 */
const IMPORT_TIMEOUT_MS = 60_000;

/** An import's counts as stored, read leniently: a row it can't read counts nothing. */
const countsSchema = z
  .object({ added: z.int().min(0), skipped: z.int().min(0) })
  .catch({ added: 0, skipped: 0 });

type AccountRow = Prisma.BudgetAccountGetPayload<{
  select: { id: true; name: true; mapping: true };
}>;
type ImportRow = Prisma.BudgetImportGetPayload<{ include: { account: false } }>;

/**
 * The caller's accounts and their latest imports, for the import screen.
 *
 * @param db - The database.
 * @param principal - An adult or admin.
 * @returns The accounts by name, and the newest {@link LISTED_IMPORTS} imports, undone ones too.
 * @throws As budgetMember: ForbiddenError, ConflictError `budget_off`.
 */
export async function listImports(db: Db, principal: Principal): Promise<BudgetImportsResponse> {
  const memberId = await budgetMember(db, principal);
  const [accounts, imports] = await Promise.all([
    db.budgetAccount.findMany({ where: { memberId }, orderBy: { name: "asc" } }),
    db.budgetImport.findMany({
      where: { memberId },
      orderBy: { createdAt: "desc" },
      take: LISTED_IMPORTS,
    }),
  ]);
  return { accounts: accounts.map(toAccount), imports: imports.map(toImport) };
}

/**
 * Imports the lines chosen from a statement file as `csv` transactions the caller paid or received, each whole in
 * their budget or split as given, in its category's direction ({@link transactionAmount}). Lines already imported into the account are skipped, so importing a file again adds
 * nothing. The account keeps the mapping the file was read by; a new name makes the account.
 *
 * @param db - The database.
 * @param principal - An adult or admin.
 * @param input - The account, mapping, file name, and lines.
 * @returns The import with its counts, and the account as it now is.
 * @throws As budgetMember; NotFoundError for an account not the caller's, or an unknown category;
 *   ValidationFailedError `archived_category`, `parts_total` and `mixed_kinds` for a line's parts, or as planShares for a
 *   split.
 * Side effects: writes `budget_account`, `budget_import`, and the lines' `budget_entry` and `budget_share` rows (and
 *   the caller's `budget` on first use); audits `budget.import`; publishes `budget` and `budget_entry` notices.
 */
export async function createImport(
  db: Db,
  principal: Principal,
  input: NewBudgetImport,
): Promise<BudgetImportResult> {
  const memberId = await budgetMember(db, principal);
  return db.$transaction(
    async (tx) => {
      const budgetId = await ensureOwnBudget(tx, memberId);
      // One import at a time per adult, so two tabs sending the same file find each other's keys.
      await tx.$queryRaw`SELECT "id" FROM "budget" WHERE "id" = ${budgetId}::uuid FOR UPDATE`;
      const account = await accountFor(tx, memberId, input);
      const kinds = await categoryKinds(tx, input.lines);
      for (const merchantId of new Set(input.lines.flatMap((line) => line.merchantId ?? []))) {
        await checkMerchant(tx, merchantId);
      }
      const keyed = input.lines.map((line) => ({ line, key: duplicateKey(account.id, line) }));
      const existing = await tx.budgetEntry.findMany({
        where: { duplicateKey: { in: keyed.map(({ key }) => key) } },
        select: { duplicateKey: true },
      });
      const taken = new Set(existing.map((row) => row.duplicateKey));
      // A line sent twice in one request is added once, like one imported before.
      const fresh = keyed.filter(({ key }) => {
        if (taken.has(key)) return false;
        taken.add(key);
        return true;
      });
      const counts = { added: fresh.length, skipped: input.lines.length - fresh.length };
      const row = await tx.budgetImport.create({
        data: { accountId: account.id, memberId, fileName: input.fileName, counts },
      });
      const entries: Prisma.BudgetEntryCreateManyInput[] = [];
      const parts: Prisma.BudgetEntryPartCreateManyInput[] = [];
      const shares: Prisma.BudgetShareCreateManyInput[] = [];
      for (const { line, key } of fresh) {
        const id = uuidv7();
        const kind = kindOf(kinds, line.categoryId);
        const total = transactionAmount(line.amount, kind);
        const planned = await linePlan(tx, memberId, line, kinds);
        entries.push({
          id,
          date: fromPlainDate(line.date),
          amount: total,
          payee: line.payee,
          merchantId: line.merchantId,
          note: line.note,
          paidByMemberId: memberId,
          source: "csv",
          importId: row.id,
          duplicateKey: key,
        });
        // One part per category the line is filed in: one for most, its merchant's proportions for some (BUD-9).
        const rows = partRows(id, memberId, planned);
        parts.push(...rows.parts);
        shares.push(...rows.shares);
      }
      await tx.budgetEntry.createMany({ data: entries });
      await tx.budgetEntryPart.createMany({ data: parts });
      await tx.budgetShare.createMany({ data: shares });
      // A merchant the person confirmed or picked for a line keeps its payee's text as an alias (#1829), in this write.
      for (const { line } of fresh) {
        if (line.learnAlias === true && line.merchantId !== null) {
          await learnAlias(tx, line.merchantId, memberId, line.payee);
        }
      }
      await recordAudit(tx, {
        principal,
        action: "budget.import",
        entity: "budget_import",
        entityId: row.id,
        diff: { account: account.name, fileName: input.fileName, ...counts },
      });
      await publishChange(tx, ["budget", "budget_entry"], [row.id]);
      return { import: toImport(row), account: toAccount(account) };
    },
    { timeout: IMPORT_TIMEOUT_MS },
  );
}

/**
 * A statement line's amount as its transaction's: in its category's direction, as every transaction is. Money out is
 * positive under an expense category and money in negative, a refund; under an income category, money in is positive.
 *
 * NOTE: a statement signs money by whether it left the account; a transaction by whether it is what its category
 * counts, so a month's spending adds up positive and a refund takes off it (BUD-3).
 *
 * @param amount - The line's amount, money out negative.
 * @param kind - Its category's kind.
 * @returns The transaction's total, in minor units.
 */
export function transactionAmount(amount: number, kind: BudgetCategoryKind): bigint {
  return kind === "expense" ? -BigInt(amount) : BigInt(amount);
}

/**
 * Undoes an import: deletes every transaction it added, with their shares in anyone's budget, however they were changed
 * since, and marks it undone. Its lines can be imported again afterwards. A second undo changes nothing.
 *
 * @param db - The database.
 * @param principal - Who imported it.
 * @param id - The import.
 * @throws As budgetMember; NotFoundError for an unknown import or someone else's.
 * Side effects: deletes `budget_entry` rows (their shares with them) and sets `budget_import.undone_at`; audits
 *   `budget.undo_import`; publishes `budget` and `budget_entry` notices.
 */
export async function undoImport(db: Db, principal: Principal, id: string): Promise<void> {
  const memberId = await budgetMember(db, principal);
  await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "budget_import" WHERE "id" = ${id}::uuid FOR UPDATE`;
    const row = await tx.budgetImport.findUnique({ where: { id } });
    if (row?.memberId !== memberId) {
      throw new NotFoundError("There is no such import.");
    }
    if (row.undoneAt !== null) return;
    // Deleted outright rather than softly, so their duplicate keys are free for the file to be imported again.
    const { count } = await tx.budgetEntry.deleteMany({ where: { importId: id } });
    await tx.budgetImport.update({ where: { id }, data: { undoneAt: fromInstant(nowInstant()) } });
    await recordAudit(tx, {
      principal,
      action: "budget.undo_import",
      entity: "budget_import",
      entityId: id,
      diff: { removed: count },
    });
    await publishChange(tx, ["budget", "budget_entry"], [id]);
  });
}

/**
 * A line's duplicate key: the SHA-256 of its account, identity, and place among the identical lines in its file.
 *
 * @param accountId - The account it's imported into.
 * @param line - The line.
 * @returns 64 hex characters.
 */
export function duplicateKey(
  accountId: string,
  line: StatementLineIdentity & { readonly occurrence: number },
): string {
  const identity = [accountId, statementLineKey(line), String(line.occurrence)].join("\u001f");
  return createHash("sha256").update(identity).digest("hex");
}

/**
 * The account an import goes into, keeping the mapping its file was read by: one of the caller's by id, or theirs by
 * name, made if new.
 *
 * @param tx - The transaction.
 * @param memberId - The importer.
 * @param input - The import.
 * @returns The account.
 * @throws NotFoundError for an id that isn't one of the caller's accounts.
 * Side effects: writes `budget_account`.
 */
async function accountFor(tx: Tx, memberId: string, input: NewBudgetImport): Promise<AccountRow> {
  const mapping = input.mapping as Prisma.InputJsonValue;
  if ("id" in input.account) {
    const found = await tx.budgetAccount.findFirst({ where: { id: input.account.id, memberId } });
    if (found === null) throw new NotFoundError("There is no such account.");
    return tx.budgetAccount.update({ where: { id: found.id }, data: { mapping } });
  }
  const { name } = input.account;
  return tx.budgetAccount.upsert({
    where: { memberId_name: { memberId, name } },
    create: { memberId, name, mapping },
    update: { mapping },
  });
}

/**
 * Checks each category the lines are filed under, once.
 *
 * @param tx - The transaction.
 * @param lines - The lines.
 * @returns Each category's kind.
 * @throws As checkCategory: NotFoundError, ValidationFailedError `archived_category`.
 */
async function categoryKinds(
  tx: Tx,
  lines: readonly BudgetImportLine[],
): Promise<Map<string, BudgetCategoryKind>> {
  const kinds = new Map<string, BudgetCategoryKind>();
  const ids = lines.flatMap((line) => [
    line.categoryId,
    ...(line.parts ?? []).map((part) => part.categoryId),
  ]);
  for (const categoryId of new Set(ids)) {
    kinds.set(categoryId, await checkCategory(tx, categoryId));
  }
  return kinds;
}

/**
 * A category's kind, which {@link categoryKinds} looked up.
 *
 * @param kinds - The kinds.
 * @param categoryId - The category.
 * @returns Its kind.
 * @throws Error when it wasn't looked up, which categoryKinds never leaves.
 */
function kindOf(
  kinds: ReadonlyMap<string, BudgetCategoryKind>,
  categoryId: string,
): BudgetCategoryKind {
  const kind = kinds.get(categoryId);
  if (kind === undefined) throw new Error(`Category ${categoryId} wasn't checked.`);
  return kind;
}

/**
 * A line's parts and their shares as written: its one category and split, or its parts (BUD-9), each turned into the
 * transaction's direction by its category's kind and split as given.
 *
 * @param tx - The transaction.
 * @param memberId - The importer, who paid.
 * @param line - The line.
 * @param kinds - Each category's kind.
 * @returns The parts planned.
 * @throws ValidationFailedError `parts_total` for parts not adding up to the line, `mixed_kinds` for spending beside
 *   income, or as planShares for a split.
 */
async function linePlan(
  tx: Tx,
  memberId: string,
  line: BudgetImportLine,
  kinds: ReadonlyMap<string, BudgetCategoryKind>,
): Promise<PlannedPart[]> {
  const given = line.parts ?? [
    { categoryId: line.categoryId, amount: line.amount, split: line.split },
  ];
  if (given.reduce((sum, part) => sum + part.amount, 0) !== line.amount) {
    throw new ValidationFailedError("The parts must add up to the line's amount.", "parts_total");
  }
  if (new Set(given.map((part) => kindOf(kinds, part.categoryId))).size > 1) {
    throw new ValidationFailedError("A line is spending or income, not both.", "mixed_kinds");
  }
  const planned: PlannedPart[] = [];
  for (const part of given) {
    const kind = kindOf(kinds, part.categoryId);
    const amount = transactionAmount(part.amount, kind);
    const shares: PlannedShare[] =
      part.split === undefined
        ? [{ memberId, amount, categoryId: part.categoryId }]
        : await planShares(tx, memberId, amount, part.categoryId, kind, part.split, []);
    planned.push({ categoryId: part.categoryId, amount, shares });
  }
  return planned;
}

/**
 * An account on the wire. Its mapping is null when this version can't read the stored one, so the screen asks for
 * the columns again rather than failing.
 *
 * @param row - The row.
 * @returns The account.
 */
function toAccount(row: AccountRow): BudgetAccount {
  const mapping = statementMappingSchema.safeParse(row.mapping);
  return { id: row.id, name: row.name, mapping: mapping.success ? mapping.data : null };
}

/**
 * An import on the wire.
 *
 * @param row - The row.
 * @returns The import.
 */
function toImport(row: ImportRow): BudgetImport {
  return {
    id: row.id,
    accountId: row.accountId,
    fileName: row.fileName,
    ...countsSchema.parse(row.counts),
    createdAt: toInstant(row.createdAt),
    undoneAt: row.undoneAt === null ? null : toInstant(row.undoneAt),
  };
}
