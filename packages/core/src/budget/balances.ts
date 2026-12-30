// balances.ts: what adults owe each other from splits, worked out when read, and the repayments that settle it.

// A balance between two adults is the shares each put on the other's payments, less what was settled (BUD-5): never
// stored, so no write can leave it wrong. A settlement counts as neither spending nor income in anyone's budget; only
// the two adults in a balance see it, whatever their budgets' sharing. One may be for a month (#2097), which the item
// carries: what's left of each month is worked out from the items by `balanceByMonth` in @app/shared.

import {
  nowInstant,
  type Temporal,
  type BudgetBalance,
  type BudgetBalanceItem,
  type BudgetSettlement,
  type NewBudgetSettlement,
} from "@app/shared";
import { recordAudit } from "../audit";
import { publishChange } from "../changes/notify";
import type { Db } from "../db";
import { fromInstant, fromPlainDate, toPlainDate } from "../db/dates";
import { ConflictError, NotFoundError, ValidationFailedError } from "../errors";
import type { BudgetSettlement as SettlementRow } from "../generated/prisma/client";
import type { Principal } from "../principal";
import { budgetMember } from "./access";

/**
 * The caller's balance with each adult they share costs with, and the splits and repayments behind each.
 *
 * @param db - The database.
 * @param principal - An adult or admin.
 * @returns A balance per other adult with anything between them, the largest first: above zero they owe the caller,
 *   below zero the caller owes them; each with its items, newest first.
 * @throws As budgetMember: ForbiddenError, ConflictError `budget_off`.
 */
export async function listBalances(db: Db, principal: Principal): Promise<BudgetBalance[]> {
  const memberId = await budgetMember(db, principal);
  const [shares, settlements] = await Promise.all([
    db.budgetShare.findMany({
      where: {
        entry: { deletedAt: null },
        OR: [
          { entry: { paidByMemberId: memberId }, memberId: { not: memberId } },
          { memberId, entry: { paidByMemberId: { not: memberId } } },
        ],
      },
      select: {
        memberId: true,
        amount: true,
        entry: { select: { id: true, date: true, payee: true, paidByMemberId: true } },
      },
    }),
    db.budgetSettlement.findMany({
      where: { deletedAt: null, OR: [{ fromMemberId: memberId }, { toMemberId: memberId }] },
    }),
  ]);
  const byOther = new Map<string, BudgetBalanceItem[]>();
  const add = (other: string, item: BudgetBalanceItem) => {
    const items = byOther.get(other) ?? [];
    // A bill across categories (BUD-9) has a share per part: they're one item, added up.
    const same = items.find((each) => each.kind === item.kind && each.id === item.id);
    if (same === undefined) {
      byOther.set(other, [...items, item]);
    } else {
      byOther.set(
        other,
        items.map((each) =>
          each === same ? { ...each, amount: each.amount + item.amount } : each,
        ),
      );
    }
  };
  for (const share of shares) {
    // Their share of my payment is theirs to pay back; my share of theirs is mine.
    const mine = share.entry.paidByMemberId === memberId;
    add(mine ? share.memberId : share.entry.paidByMemberId, {
      kind: "split",
      id: share.entry.id,
      date: toPlainDate(share.entry.date),
      label: share.entry.payee,
      amount: mine ? Number(share.amount) : -Number(share.amount),
    });
  }
  for (const settlement of settlements) {
    // Paid back to me, they owe less; paid back by me, I do.
    const toMe = settlement.toMemberId === memberId;
    add(toMe ? settlement.fromMemberId : settlement.toMemberId, {
      kind: "settlement",
      id: settlement.id,
      date: toPlainDate(settlement.date),
      label: settlement.note,
      amount: toMe ? -Number(settlement.amount) : Number(settlement.amount),
      month: settlementMonth(settlement),
    });
  }
  return [...byOther.entries()]
    .map(([other, items]) => ({
      memberId: other,
      amount: items.reduce((sum, item) => sum + item.amount, 0),
      items: items.sort((a, b) => b.date.toString().localeCompare(a.date.toString())),
    }))
    .sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount));
}

/**
 * Records a repayment between the caller and another adult, either way (BUD-5), with an id the browser may choose.
 *
 * @param db - The database.
 * @param principal - One of the two adults.
 * @param input - Who paid whom, how much, the day, a note, and the month it was for, if one.
 * @returns The settlement, and whether this call made it: the same id answers with it as it is, so a replay records it
 *   once.
 * @throws As budgetMember; ValidationFailedError `not_party` when the caller isn't one of the two, `same_member` for
 *   one adult both ways, `not_an_adult` for someone who isn't an adult or admin; ConflictError `exists` for an id used
 *   by another settlement.
 * Side effects: writes `budget_settlement`; audits `budget.settle`; publishes a `budget_entry` notice.
 */
export async function createSettlement(
  db: Db,
  principal: Principal,
  input: NewBudgetSettlement,
): Promise<{ readonly settlement: BudgetSettlement; readonly created: boolean }> {
  const memberId = await budgetMember(db, principal);
  if (input.fromMemberId === input.toMemberId) {
    throw new ValidationFailedError("A repayment goes from one adult to another.", "same_member");
  }
  if (input.fromMemberId !== memberId && input.toMemberId !== memberId) {
    throw new ValidationFailedError("You can only record repayments of your own.", "not_party");
  }
  return db.$transaction(async (tx) => {
    if (input.id !== undefined) {
      const existing = await tx.budgetSettlement.findUnique({ where: { id: input.id } });
      if (existing !== null) {
        const same =
          existing.fromMemberId === input.fromMemberId && existing.toMemberId === input.toMemberId;
        if (!same || existing.deletedAt !== null) {
          throw new ConflictError("A repayment with this id is somewhere else.", "exists");
        }
        return { settlement: toSettlement(existing), created: false };
      }
    }
    const other = input.fromMemberId === memberId ? input.toMemberId : input.fromMemberId;
    const adult = await tx.member.count({ where: { id: other, role: { in: ["admin", "adult"] } } });
    if (adult === 0) {
      throw new ValidationFailedError("Repayments are between adults.", "not_an_adult");
    }
    const row = await tx.budgetSettlement.create({
      data: {
        ...(input.id === undefined ? {} : { id: input.id }),
        fromMemberId: input.fromMemberId,
        toMemberId: input.toMemberId,
        amount: BigInt(input.amount),
        date: fromPlainDate(input.date),
        month: input.month === null ? null : fromPlainDate(input.month.toPlainDate({ day: 1 })),
        note: input.note,
      },
    });
    await recordAudit(tx, {
      principal,
      action: "budget.settle",
      entity: "budget_settlement",
      entityId: row.id,
      diff: {
        fromMemberId: row.fromMemberId,
        toMemberId: row.toMemberId,
        amount: input.amount,
        month: input.month?.toString() ?? null,
      },
    });
    await publishChange(tx, ["budget_entry"], [row.id]);
    return { settlement: toSettlement(row), created: true };
  });
}

/**
 * Deletes a repayment softly; either of its two adults may. One already deleted stays so.
 *
 * @param db - The database.
 * @param principal - One of the two adults.
 * @param id - The settlement.
 * @throws As budgetMember; NotFoundError for one that doesn't exist or isn't between the caller and someone.
 * Side effects: sets `budget_settlement.deleted_at`; audits `budget.unsettle`; publishes a `budget_entry` notice.
 */
export async function deleteSettlement(db: Db, principal: Principal, id: string): Promise<void> {
  const memberId = await budgetMember(db, principal);
  await db.$transaction(async (tx) => {
    const row = await tx.budgetSettlement.findUnique({ where: { id } });
    if (row === null || (row.fromMemberId !== memberId && row.toMemberId !== memberId)) {
      throw new NotFoundError("There is no such repayment.");
    }
    if (row.deletedAt !== null) return;
    await tx.budgetSettlement.update({
      where: { id },
      data: { deletedAt: fromInstant(nowInstant()) },
    });
    await recordAudit(tx, {
      principal,
      action: "budget.unsettle",
      entity: "budget_settlement",
      entityId: id,
      diff: { amount: Number(row.amount) },
    });
    await publishChange(tx, ["budget_entry"], [id]);
  });
}

/**
 * A settlement as the API returns it.
 *
 * @param row - The row.
 * @returns The settlement.
 */
function toSettlement(row: SettlementRow): BudgetSettlement {
  return {
    id: row.id,
    fromMemberId: row.fromMemberId,
    toMemberId: row.toMemberId,
    amount: Number(row.amount),
    date: toPlainDate(row.date),
    note: row.note,
    month: settlementMonth(row),
  };
}

/**
 * The month a settlement was for.
 *
 * @param row - The row, its month kept as the month's first day.
 * @returns The month, or null for one toward the whole balance.
 */
function settlementMonth(row: SettlementRow): Temporal.PlainYearMonth | null {
  return row.month === null ? null : toPlainDate(row.month).toPlainYearMonth();
}
