// shares.ts: what the adult a share was split with can do with it: file it under another of the household's categories,
// or send it back to the payer.

// A share lands in its adult's budget at once, with no step to accept it (docs/decisions/1222-budget.md); these are how
// they disagree with one. Sending one back moves its amount onto the payer's own share of the same part, so the part,
// and the total, still add up. On a bill across categories (BUD-9) each part's share is refiled and sent back alone.

import type { BudgetEntry } from "@app/shared";
import { publishChange } from "../changes/notify";
import type { Db, Tx } from "../db";
import { NotFoundError, ValidationFailedError } from "../errors";
import type { Principal } from "../principal";
import { budgetMember } from "./access";
import { checkCategory, readEntry } from "./entries";

/**
 * Files one's own share of a transaction under another category (BUD-4).
 *
 * @param db - The database.
 * @param principal - The adult the share counts for.
 * @param shareId - The share.
 * @param categoryId - The category to file it under.
 * @returns The transaction as their budget sees it.
 * @throws As budgetMember: ForbiddenError, ConflictError `budget_off`; NotFoundError for a share that isn't theirs or
 *   whose transaction was deleted, or an unknown category; ValidationFailedError `archived_category`, or
 *   `income_not_split` for a category of the other kind than the payer's.
 * Side effects: writes the `budget_share`; publishes a `budget_entry` notice.
 */
export async function refileShare(
  db: Db,
  principal: Principal,
  shareId: string,
  categoryId: string,
): Promise<BudgetEntry> {
  const memberId = await budgetMember(db, principal);
  return db.$transaction(async (tx) => {
    const share = await lockOwnShare(tx, shareId, memberId);
    const kind = await checkCategory(tx, categoryId);
    const part = await tx.budgetEntryPart.findUnique({
      where: { id: share.partId },
      select: { category: { select: { kind: true } } },
    });
    // Income is never split, so a share is spending in either budget: refiling can't turn it into income.
    if (part !== null && part.category.kind !== kind) {
      throw new ValidationFailedError("A share stays spending.", "income_not_split");
    }
    await tx.budgetShare.update({ where: { id: shareId }, data: { categoryId } });
    await publishChange(tx, ["budget_entry"], [share.entryId]);
    return readEntry(tx, share.entryId, memberId);
  });
}

/**
 * Sends one's share of someone else's payment back to them: its amount goes onto the payer's own share (BUD-4).
 *
 * @param db - The database.
 * @param principal - The adult the share counts for.
 * @param shareId - The share.
 * @throws As {@link refileShare}; ValidationFailedError `own_share` for the payer's own share.
 * Side effects: deletes the `budget_share` and adds its amount to the payer's; publishes a `budget_entry` notice.
 */
export async function sendBackShare(db: Db, principal: Principal, shareId: string): Promise<void> {
  const memberId = await budgetMember(db, principal);
  await db.$transaction(async (tx) => {
    const share = await lockOwnShare(tx, shareId, memberId);
    if (share.paidByMemberId === memberId) {
      throw new ValidationFailedError("This is your own payment.", "own_share");
    }
    await tx.budgetShare.updateMany({
      where: { partId: share.partId, memberId: share.paidByMemberId },
      data: { amount: { increment: share.amount } },
    });
    await tx.budgetShare.delete({ where: { id: shareId } });
    await publishChange(tx, ["budget_entry"], [share.entryId]);
  });
}

/**
 * Reads one's own share under its transaction's row lock, which the payer's edits take too.
 *
 * @param tx - The transaction.
 * @param shareId - The share.
 * @param memberId - Who it must count for.
 * @returns The share, with its transaction and payer.
 * @throws NotFoundError for a share that isn't theirs, or whose transaction was deleted.
 */
async function lockOwnShare(
  tx: Tx,
  shareId: string,
  memberId: string,
): Promise<{ entryId: string; partId: string; amount: bigint; paidByMemberId: string }> {
  const found = await tx.budgetShare.findUnique({
    where: { id: shareId },
    select: { entryId: true, memberId: true },
  });
  if (found?.memberId !== memberId) throw new NotFoundError("There is no such share.");
  await tx.$queryRaw`SELECT "id" FROM "budget_entry" WHERE "id" = ${found.entryId}::uuid FOR UPDATE`;
  const share = await tx.budgetShare.findUnique({
    where: { id: shareId },
    select: {
      entryId: true,
      partId: true,
      amount: true,
      entry: { select: { paidByMemberId: true, deletedAt: true } },
    },
  });
  if (share?.entry.deletedAt !== null) {
    throw new NotFoundError("There is no such share.");
  }
  return {
    entryId: share.entryId,
    partId: share.partId,
    amount: share.amount,
    paidByMemberId: share.entry.paidByMemberId,
  };
}
