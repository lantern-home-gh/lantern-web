// ties.ts: incomes tied to the expenses they pay back: tying and untying, from either side, by the adult who paid the
// expense and received the income.

// BUD-10 (#1891, #1991; docs/decisions/1890-paid-back.md, 1990-paid-back-several.md). A tie is a `budget_tie` row,
// unique per pair. Ties are many to many, but every tie keeps an end with no other tie, so a tie is refused when both
// sides already have ties, or when a side is one of several another transaction has. Both writes replay safely, as
// the offline queue resends them (DSP-8): tying a pair already tied, or untying what's untied, changes nothing.

import { tieAllowed, type BudgetTieBody } from "@app/shared";
import { recordAudit } from "../audit";
import { publishChange } from "../changes/notify";
import type { Db, Tx } from "../db";
import { ConflictError, ValidationFailedError } from "../errors";
import type { Principal } from "../principal";
import { budgetMember } from "./access";
import { entryKind, lockEntry } from "./entries";
import { tieGraph } from "./tie-graph";

/**
 * Takes the adult's tie lock for the rest of the transaction.
 *
 * NOTE: the shape check reads the ties at both sides and at the transactions they're tied to, and two ties each fine
 * alone can break the shape together (an income and an expense each gaining a first tie to the other's partner). Each
 * adult's ties are their own, so one lock per adult serializes exactly the writes that could race. A transaction's
 * delete or change of kind only removes ties, which never breaks the shape, so it doesn't take it.
 *
 * @param tx - The transaction.
 * @param memberId - The adult.
 */
async function lockTies(tx: Tx, memberId: string): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`budget_tie:${memberId}`}::text, 0))`;
}

/**
 * Ties an income to an expense it pays back.
 *
 * @param db - The database.
 * @param principal - The adult who paid the expense and received the income.
 * @param body - The income and the expense.
 * @throws As budgetMember: ForbiddenError (a child, the contributor, a display, elevated too) and ConflictError
 *   `budget_off`; NotFoundError for a transaction that isn't theirs or is deleted; ForbiddenError `payer_only` for one
 *   they have a share of but didn't pay; ValidationFailedError `tie_kinds` unless the first is an income and the
 *   second an expense, and `tie_amount` unless both totals are above zero; ConflictError `already_tied` when the tie
 *   would break the shape: both already have ties, or one is one of several another transaction has.
 * Side effects: a `budget_tie` row; an audit row (`budget.tie`); a `budget_entry` notice.
 */
export async function tieBudgetEntries(
  db: Db,
  principal: Principal,
  body: BudgetTieBody,
): Promise<void> {
  const memberId = await budgetMember(db, principal);
  const { incomeId, expenseId } = body;
  if (incomeId === expenseId) {
    throw new ValidationFailedError("A transaction can't pay itself back.", "tie_kinds");
  }
  await db.$transaction(async (tx) => {
    await lockTies(tx, memberId);
    // Both rows in id order, as any two writes to the same pair would take them.
    const [first, second] = [incomeId, expenseId].sort();
    const locked = new Map([
      [first, await lockEntry(tx, first ?? "", memberId)],
      [second, await lockEntry(tx, second ?? "", memberId)],
    ]);
    const income = locked.get(incomeId);
    const expense = locked.get(expenseId);
    if (income === undefined || expense === undefined) return;
    if (
      (await entryKind(tx, incomeId)) !== "income" ||
      (await entryKind(tx, expenseId)) !== "expense"
    ) {
      throw new ValidationFailedError("An income pays back an expense.", "tie_kinds");
    }
    if (income.amount <= 0n || expense.amount <= 0n) {
      throw new ValidationFailedError("Only money in pays back money out.", "tie_amount");
    }
    const { links } = await tieGraph(tx, [incomeId, expenseId]);
    // A replay of the same tie changes nothing.
    if (links.some((link) => link.incomeId === incomeId && link.expenseId === expenseId)) return;
    if (!tieAllowed(links, incomeId, expenseId)) {
      throw new ConflictError(
        "These can't be tied: both already have ties, or one is one of several another has.",
        "already_tied",
      );
    }
    await tx.budgetTie.create({ data: { incomeId, expenseId } });
    await recordAudit(tx, {
      principal,
      action: "budget.tie",
      entity: "budget_entry",
      entityId: incomeId,
      diff: { incomeId, expenseId },
    });
    await publishChange(tx, ["budget_entry"], [incomeId, expenseId]);
  });
}

/**
 * Unties a transaction from one other side, or from every one, whichever side it is; what's untied stays so.
 *
 * @param db - The database.
 * @param principal - The adult who paid it.
 * @param id - The income or the expense.
 * @param other - The other side of the one tie to untie; undefined for every tie of the transaction, as apps from
 *   before many-to-many ask.
 * @throws As {@link tieBudgetEntries}, but untied is no error.
 * Side effects: deletes the `budget_tie` rows; an audit row (`budget.untie`) per tie and a `budget_entry` notice when
 *   any was tied.
 */
export async function untieBudgetEntry(
  db: Db,
  principal: Principal,
  id: string,
  other?: string,
): Promise<void> {
  const memberId = await budgetMember(db, principal);
  await db.$transaction(async (tx) => {
    await lockEntry(tx, id, memberId);
    const ties = await tx.budgetTie.findMany({
      where: {
        OR: [
          { incomeId: id, ...(other === undefined ? {} : { expenseId: other }) },
          { expenseId: id, ...(other === undefined ? {} : { incomeId: other }) },
        ],
      },
      select: { id: true, incomeId: true, expenseId: true },
    });
    if (ties.length === 0) return;
    await tx.budgetTie.deleteMany({ where: { id: { in: ties.map((tie) => tie.id) } } });
    for (const tie of ties) {
      await recordAudit(tx, {
        principal,
        action: "budget.untie",
        entity: "budget_entry",
        entityId: tie.incomeId,
        diff: { incomeId: tie.incomeId, expenseId: tie.expenseId },
      });
    }
    await publishChange(
      tx,
      ["budget_entry"],
      [...new Set(ties.flatMap((tie) => [tie.incomeId, tie.expenseId]))],
    );
  });
}
