// repeats.ts: transactions that repeat monthly: made, changed, and stopped by their payer, and each month's copy added
// once by the worker.

// A repeat keeps the month whose copy comes next (`next_month`) and moves it on as each copy is added, so a copy that
// was deleted, and later purged, is never added again; changing a repeat changes only the copies still to come. Each
// copy's id is derived from the repeat and its month, and the month moves on in the same transaction as the copy is
// written, so a retried run adds nothing twice (BUD-3).

import {
  budgetRepeatEntrySchema,
  nowInstant,
  Temporal,
  type BudgetRepeat,
  type BudgetRepeatEntry,
  type BudgetRepeatPatch,
  type NewBudgetRepeat,
} from "@app/shared";
import { createHash } from "node:crypto";
import { publishChange } from "../changes/notify";
import { householdDate } from "../chores/schedule";
import type { Db, Tx } from "../db";
import { fromPlainDate, toPlainDate } from "../db/dates";
import { ConflictError, NotFoundError, ValidationFailedError } from "../errors";
import type { BudgetRepeat as RepeatRow } from "../generated/prisma/client";
import { getHouseholdSettings } from "../household/household";
import type { Principal } from "../principal";
import { budgetMember, ensureOwnBudget } from "./access";
import { checkCategory, partRows, planShares, type PlannedShare } from "./entries";

/**
 * The caller's repeats still going, by the day of the month they fall on.
 *
 * @param db - The database.
 * @param principal - An adult or admin.
 * @returns Their repeats.
 * @throws As budgetMember: ForbiddenError, ConflictError `budget_off`.
 */
export async function listRepeats(db: Db, principal: Principal): Promise<BudgetRepeat[]> {
  const memberId = await budgetMember(db, principal);
  const rows = await db.budgetRepeat.findMany({
    where: { memberId, active: true },
    orderBy: [{ dayOfMonth: "asc" }, { createdAt: "asc" }],
  });
  return rows.flatMap((row) => {
    const repeat = toRepeat(row);
    return repeat === null ? [] : [repeat];
  });
}

/**
 * Makes a repeat the caller pays, its first copy in the month given, checked as a transaction would be.
 *
 * @param db - The database.
 * @param principal - An adult or admin, its payer.
 * @param input - The copy, the day of the month, the first month, and optionally an id minted in the browser.
 * @returns The repeat, and whether this call made it: the same id answers with it as it is.
 * @throws As budgetMember; ConflictError `exists` for an id used by someone else's or a stopped repeat; NotFoundError
 *   for an unknown category; ValidationFailedError `archived_category`, or as planShares for a split.
 * Side effects: writes `budget_repeat` (and the caller's `budget` on first use); publishes a `budget_entry` notice.
 */
export async function createRepeat(
  db: Db,
  principal: Principal,
  input: NewBudgetRepeat,
): Promise<{ readonly repeat: BudgetRepeat; readonly created: boolean }> {
  const memberId = await budgetMember(db, principal);
  return db.$transaction(async (tx) => {
    if (input.id !== undefined) {
      const existing = await tx.budgetRepeat.findUnique({ where: { id: input.id } });
      if (existing !== null) {
        const repeat = toRepeat(existing);
        if (existing.memberId !== memberId || !existing.active || repeat === null) {
          throw new ConflictError("A repeat with this id is somewhere else.", "exists");
        }
        return { repeat, created: false };
      }
    }
    await checkEntry(tx, memberId, input.entry);
    await ensureOwnBudget(tx, memberId);
    const row = await tx.budgetRepeat.create({
      data: {
        ...(input.id === undefined ? {} : { id: input.id }),
        memberId,
        dayOfMonth: input.dayOfMonth,
        entry: input.entry,
        nextMonth: fromPlainDate(input.startMonth.toPlainDate({ day: 1 })),
      },
    });
    await publishChange(tx, ["budget_entry"], [row.id]);
    return { repeat: toRepeat(row) ?? unreadable(row.id), created: true };
  });
}

/**
 * Changes the day or the copy of one of the caller's repeats, for the copies still to come; those already added stay
 * as they are.
 *
 * @param db - The database.
 * @param principal - Its payer.
 * @param id - The repeat.
 * @param patch - The new day of the month, or the new copy, whole.
 * @returns The repeat.
 * @throws As budgetMember; NotFoundError for one that doesn't exist, was stopped, or is someone else's; as createRepeat
 *   for the copy.
 * Side effects: writes `budget_repeat`; publishes a `budget_entry` notice.
 */
export async function updateRepeat(
  db: Db,
  principal: Principal,
  id: string,
  patch: BudgetRepeatPatch,
): Promise<BudgetRepeat> {
  const memberId = await budgetMember(db, principal);
  return db.$transaction(async (tx) => {
    await lockRepeat(tx, id, memberId);
    if (patch.entry !== undefined) await checkEntry(tx, memberId, patch.entry);
    const row = await tx.budgetRepeat.update({
      where: { id },
      data: {
        ...(patch.dayOfMonth === undefined ? {} : { dayOfMonth: patch.dayOfMonth }),
        ...(patch.entry === undefined ? {} : { entry: patch.entry }),
      },
    });
    await publishChange(tx, ["budget_entry"], [id]);
    return toRepeat(row) ?? unreadable(id);
  });
}

/**
 * Stops one of the caller's repeats: no copy is added after this, and those already added stay. Stopping one already
 * stopped changes nothing.
 *
 * @param db - The database.
 * @param principal - Its payer.
 * @param id - The repeat.
 * @throws As budgetMember; NotFoundError for one that doesn't exist or is someone else's.
 * Side effects: sets `budget_repeat.active` false; publishes a `budget_entry` notice.
 */
export async function stopRepeat(db: Db, principal: Principal, id: string): Promise<void> {
  const memberId = await budgetMember(db, principal);
  await db.$transaction(async (tx) => {
    const row = await tx.budgetRepeat.findUnique({ where: { id } });
    if (row?.memberId !== memberId) throw new NotFoundError("There is no such repeat.");
    if (!row.active) return;
    await tx.budgetRepeat.update({ where: { id }, data: { active: false } });
    await publishChange(tx, ["budget_entry"], [id]);
  });
}

/**
 * Adds every copy due by the household's today (the worker's daily `add-budget-repeats`): for each repeat still going
 * whose payer is an active adult, each month from its next one whose day has come, then moves the next month on.
 * Nothing while the budget is off.
 *
 * @param db - The database.
 * @param now - The time to work from.
 * @returns How many copies were added.
 * Side effects: writes `budget_entry` and `budget_share` rows with `source` `repeat`, and `budget_repeat.next_month`;
 *   publishes a `budget_entry` notice per repeat that added any.
 */
export async function addDueRepeats(db: Db, now: Temporal.Instant = nowInstant()): Promise<number> {
  if (!(await getHouseholdSettings(db)).budget) return 0;
  const household = await db.household.findFirst({ select: { timezone: true } });
  const today = householdDate(now, household?.timezone ?? "UTC");
  const due = await db.budgetRepeat.findMany({
    where: {
      active: true,
      nextMonth: { lte: fromPlainDate(today) },
      member: { active: true, role: { in: ["admin", "adult"] } },
    },
    select: { id: true },
  });
  let added = 0;
  for (const { id } of due) {
    added += await db.$transaction(async (tx) => addCopies(tx, id, today));
  }
  return added;
}

/**
 * Adds one repeat's due copies under its row lock, so two runs never add the same month.
 *
 * @param tx - The transaction.
 * @param id - The repeat.
 * @param today - The household's today.
 * @returns How many were added.
 */
async function addCopies(tx: Tx, id: string, today: Temporal.PlainDate): Promise<number> {
  await tx.$queryRaw`SELECT 1 FROM budget_repeat WHERE id = ${id}::uuid FOR UPDATE`;
  const row = await tx.budgetRepeat.findUniqueOrThrow({ where: { id } });
  const entry = budgetRepeatEntrySchema.safeParse(row.entry);
  // NOTE: the writes check every copy before storing it, so this only guards against a row edited by hand.
  if (!row.active || !entry.success) return 0;
  const from = toPlainDate(row.nextMonth).toPlainYearMonth();
  let month = from;
  let added = 0;
  for (;;) {
    // The 31st falls on a shorter month's last day.
    const date = month.toPlainDate({ day: Math.min(row.dayOfMonth, month.daysInMonth) });
    if (Temporal.PlainDate.compare(date, today) > 0) break;
    const copyId = repeatCopyId(id, month);
    if ((await tx.budgetEntry.count({ where: { id: copyId } })) === 0) {
      const shares = await copyShares(tx, row.memberId, entry.data);
      await ensureOwnBudget(tx, row.memberId);
      await tx.budgetEntry.create({
        data: {
          id: copyId,
          date: fromPlainDate(date),
          amount: BigInt(entry.data.amount),
          payee: entry.data.payee,
          note: entry.data.note,
          paidByMemberId: row.memberId,
          source: "repeat",
          repeatId: id,
        },
      });
      // A copy is one part, its category's (BUD-9).
      const rows = partRows(copyId, row.memberId, [
        { categoryId: entry.data.categoryId, amount: BigInt(entry.data.amount), shares },
      ]);
      await tx.budgetEntryPart.createMany({ data: rows.parts });
      await tx.budgetShare.createMany({ data: rows.shares });
      added += 1;
    }
    month = month.add({ months: 1 });
  }
  // A month whose day hasn't come yet stays next; the row is written only once a copy's month has passed.
  if (!month.equals(from)) {
    await tx.budgetRepeat.update({
      where: { id },
      data: { nextMonth: fromPlainDate(month.toPlainDate({ day: 1 })) },
    });
  }
  if (added > 0) await publishChange(tx, ["budget_entry"], [id]);
  return added;
}

/**
 * A copy's shares. The money moves whether or not the rule still fits, so a category archived since stays, and a split
 * with someone who is no longer an active adult falls back to the payer alone rather than losing the month.
 *
 * @param tx - The transaction.
 * @param payerId - Who pays.
 * @param entry - The copy.
 * @returns The shares, the payer's first.
 * @throws NotFoundError for a category deleted since, which never happens while it has shares.
 */
async function copyShares(
  tx: Tx,
  payerId: string,
  entry: BudgetRepeatEntry,
): Promise<PlannedShare[]> {
  const kind = await checkCategory(tx, entry.categoryId, true);
  const total = BigInt(entry.amount);
  try {
    return await planShares(tx, payerId, total, entry.categoryId, kind, entry.split, []);
  } catch (error) {
    if (!(error instanceof ValidationFailedError)) throw error;
    return [{ memberId: payerId, amount: total, categoryId: entry.categoryId }];
  }
}

/**
 * Checks a repeat's copy as a new transaction is checked.
 *
 * @param tx - The transaction.
 * @param memberId - Its payer.
 * @param entry - The copy.
 * @throws NotFoundError for an unknown category; ValidationFailedError `archived_category`, or as planShares.
 */
async function checkEntry(tx: Tx, memberId: string, entry: BudgetRepeatEntry): Promise<void> {
  const kind = await checkCategory(tx, entry.categoryId);
  await planShares(tx, memberId, BigInt(entry.amount), entry.categoryId, kind, entry.split, []);
}

/**
 * Locks one of the payer's repeats still going for a change.
 *
 * @param tx - The transaction.
 * @param id - The repeat.
 * @param memberId - The payer.
 * @throws NotFoundError for one that doesn't exist, was stopped, or is someone else's.
 */
async function lockRepeat(tx: Tx, id: string, memberId: string): Promise<void> {
  const rows = await tx.$queryRaw<{ member_id: string; active: boolean }[]>`
    SELECT member_id::text, active FROM budget_repeat WHERE id = ${id}::uuid FOR UPDATE`;
  const row = rows[0];
  if (row?.member_id !== memberId || !row.active) {
    throw new NotFoundError("There is no such repeat.");
  }
}

/**
 * The id a month's copy takes: a version-8 UUID from the repeat and the month, so a run that stops part way and runs
 * again finds the copies it made.
 *
 * @param repeatId - The repeat.
 * @param month - The month.
 * @returns The id.
 */
export function repeatCopyId(repeatId: string, month: Temporal.PlainYearMonth): string {
  const hex = createHash("sha256")
    .update(`budget-repeat/${repeatId}/${month.toString()}`)
    .digest("hex")
    .slice(0, 32);
  // The variant's two high bits are 10 (RFC 9562, 4.1), so the 17th digit is one of 8, 9, a, or b.
  const variant = "89ab".charAt(Number.parseInt(hex.charAt(16), 16) % 4);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-8${hex.slice(13, 16)}-${variant}${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

/**
 * A repeat as the API returns it, or null for a copy stored in a shape the schema no longer reads.
 *
 * @param row - The row.
 * @returns The repeat.
 */
function toRepeat(row: RepeatRow): BudgetRepeat | null {
  const entry = budgetRepeatEntrySchema.safeParse(row.entry);
  if (!entry.success) return null;
  return {
    id: row.id,
    dayOfMonth: row.dayOfMonth,
    entry: entry.data,
    nextMonth: toPlainDate(row.nextMonth).toPlainYearMonth(),
  };
}

/**
 * Fails for a repeat just written that doesn't read back, which a write checked by the schema never leaves.
 *
 * @param id - The repeat.
 * @returns Never.
 * @throws Error always.
 */
function unreadable(id: string): never {
  throw new Error(`Repeat ${id} doesn't read back.`);
}
