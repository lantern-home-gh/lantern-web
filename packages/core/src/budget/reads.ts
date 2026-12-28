// reads.ts: a budget's month and year as the spreadsheet shows them: each category's plan and actual gathered from the
// database, then worked out by the shared figures, for one budget or the Household view's several added up.

// The Household view adds up the person's own budget and those shared with them (BUD-1): its plans and shares are the
// same rows, summed by category, so its figures follow from the same code as one budget's.

// Paid back (BUD-10, #1892, #1991): a tied transaction's actuals are its payer's own shares less its ties' amounts
// (`tiedTotals`), spread over a bill's parts in proportion (`allocateTied`), each side in its own month; another
// adult's share of a split counts in full. Only the actuals are netted; the listings keep the full amounts.

import {
  allocateTied,
  monthFigures,
  yearFigures,
  Temporal,
  type CategoryLine,
  type MonthFigures,
  type YearFigures,
  type YearLine,
  categoryTops,
  type CategoryTop,
  type CountedShare,
} from "@app/shared";
import type { Db } from "../db";
import { fromPlainDate, toPlainDate } from "../db/dates";
import type { Principal } from "../principal";
import { budgetAccess, listBudgets } from "./access";
import { tiedTotals } from "./tie-graph";

/** A category as the reads need it. */
interface CategoryRow {
  readonly id: string;
  readonly kind: "income" | "expense";
  readonly archivedAt: Date | null;
}

/**
 * One budget's month, or the Household view's.
 *
 * @param db - The database.
 * @param principal - The budget's owner or an adult it's shared with; for the Household view, any adult.
 * @param budgetId - The budget, or `household` for the Household view.
 * @param month - The month.
 * @returns The month's figures.
 * @throws As budgetAccess (or listBudgets for the Household view): ForbiddenError, ConflictError `budget_off`,
 *   NotFoundError.
 * Side effects: the Household view may make the person's own budget, as listing budgets does.
 */
export async function budgetMonth(
  db: Db,
  principal: Principal,
  budgetId: string,
  month: Temporal.PlainYearMonth,
): Promise<MonthFigures & { readonly top: CategoryTop[] }> {
  const owners = await ownersOf(db, principal, budgetId);
  const { lines, top } = await gather(db, owners, month.toPlainDate({ day: 1 }), 1);
  return {
    ...monthFigures(
      lines.map((line) => ({
        categoryId: line.categoryId,
        kind: line.kind,
        planned: line.planned[0] ?? 0,
        actual: line.actual[0] ?? 0,
      })) satisfies CategoryLine[],
    ),
    top,
  };
}

/**
 * One budget's year, or the Household view's.
 *
 * @param db - The database.
 * @param principal - As {@link budgetMonth}.
 * @param budgetId - The budget, or `household`.
 * @param year - The year.
 * @returns The year's figures.
 * @throws As {@link budgetMonth}.
 * Side effects: as {@link budgetMonth}.
 */
export async function budgetYear(
  db: Db,
  principal: Principal,
  budgetId: string,
  year: number,
): Promise<YearFigures & { readonly top: CategoryTop[] }> {
  const owners = await ownersOf(db, principal, budgetId);
  const { lines, top } = await gather(
    db,
    owners,
    Temporal.PlainDate.from({ year, month: 1, day: 1 }),
    12,
  );
  return { ...yearFigures(lines), top };
}

/**
 * Whose budgets a read adds up.
 *
 * @param db - The database.
 * @param principal - Who is asking.
 * @param budgetId - A budget, or `household`.
 * @returns The members whose budgets count.
 * @throws As budgetAccess or listBudgets.
 */
async function ownersOf(db: Db, principal: Principal, budgetId: string): Promise<string[]> {
  if (budgetId === "household") {
    return (await listBudgets(db, principal)).budgets.map((budget) => budget.memberId);
  }
  return [(await budgetAccess(db, principal, budgetId)).ownerId];
}

/**
 * Each category's planned and actual amounts by month, added up over the budgets of the members given.
 *
 * @param db - The database.
 * @param owners - Whose budgets count.
 * @param start - The first month's first day.
 * @param months - How many months, from it.
 * @returns A line per category that's live or has a plan or an amount, in the categories' order; and each category's
 *   largest transactions, by what each counts there netted, from the same shares (`categoryTops`, #1909), so they list
 *   only transactions the reader already reads.
 */
async function gather(
  db: Db,
  owners: readonly string[],
  start: Temporal.PlainDate,
  months: number,
): Promise<{ lines: YearLine[]; top: CategoryTop[] }> {
  const end = start.add({ months });
  const [categories, plans, shares] = await Promise.all([
    db.budgetCategory.findMany({
      orderBy: [{ kind: "asc" }, { sortOrder: "asc" }, { createdAt: "asc" }],
      select: { id: true, kind: true, archivedAt: true },
    }),
    db.budgetPlan.findMany({
      where: {
        budget: { memberId: { in: [...owners] } },
        OR: [{ month: null }, { month: { gte: fromPlainDate(start), lt: fromPlainDate(end) } }],
      },
      select: { budgetId: true, categoryId: true, month: true, amount: true },
    }),
    db.budgetShare.findMany({
      where: {
        memberId: { in: [...owners] },
        entry: { deletedAt: null, date: { gte: fromPlainDate(start), lt: fromPlainDate(end) } },
      },
      select: {
        categoryId: true,
        amount: true,
        memberId: true,
        entry: {
          select: {
            id: true,
            date: true,
            amount: true,
            payee: true,
            paidByMemberId: true,
          },
        },
      },
    }),
  ]);
  const indexOf = (date: Date) => {
    const day = toPlainDate(date);
    return (day.year - start.year) * 12 + day.month - start.month;
  };
  const lines = new Map(
    categories.map((category: CategoryRow) => [
      category.id,
      {
        category,
        planned: Array.from({ length: months }, () => 0),
        actual: Array.from({ length: months }, () => 0),
      },
    ]),
  );
  // Each budget's plan per month is its own for that month, else every month's; then the budgets are added up.
  const perBudget = new Map<
    string,
    { categoryId: string; every: number; own: Map<number, number> }
  >();
  for (const plan of plans) {
    const key = `${plan.budgetId}/${plan.categoryId}`;
    const found = perBudget.get(key) ?? { categoryId: plan.categoryId, every: 0, own: new Map() };
    if (plan.month === null) found.every = Number(plan.amount);
    else found.own.set(indexOf(plan.month), Number(plan.amount));
    perBudget.set(key, found);
  }
  for (const plan of perBudget.values()) {
    const line = lines.get(plan.categoryId);
    for (let index = 0; line !== undefined && index < months; index += 1) {
      line.planned[index] = (line.planned[index] ?? 0) + (plan.own.get(index) ?? plan.every);
    }
  }
  // Ties net only the payer's own shares, so only the transactions the owners paid are looked up.
  const tied = await tiedTotals(db, [
    ...new Set(
      shares
        .filter((share) => share.memberId === share.entry.paidByMemberId)
        .map((share) => share.entry.id),
    ),
  ]);
  const cuts = tiedCuts(shares, tied);
  const counted: CountedShare[] = [];
  shares.forEach((share, at) => {
    const line = lines.get(share.categoryId);
    const index = indexOf(share.entry.date);
    const amount = share.amount - (cuts.get(at) ?? 0n);
    if (line !== undefined) line.actual[index] = (line.actual[index] ?? 0) + Number(amount);
    counted.push({
      categoryId: share.categoryId,
      entryId: share.entry.id,
      payee: share.entry.payee,
      date: toPlainDate(share.entry.date),
      amount: Number(amount),
    });
  });
  const kept = [...lines.values()]
    .filter(
      (line) =>
        line.category.archivedAt === null ||
        line.planned.some((amount) => amount !== 0) ||
        line.actual.some((amount) => amount !== 0),
    )
    .map((line) => ({
      categoryId: line.category.id,
      kind: line.category.kind,
      planned: line.planned,
      actual: line.actual,
    }));
  return { lines: kept, top: categoryTops(counted) };
}

/** A share as the reads gather it, with whose payment it's of. */
interface GatheredShare {
  readonly memberId: string;
  readonly amount: bigint;
  readonly entry: { readonly id: string; readonly paidByMemberId: string };
}

/**
 * What ties take off each share gathered: on each tied transaction, the payer's own shares less its ties' amounts,
 * spread over the parts in proportion (BUD-10).
 *
 * @param shares - The shares gathered.
 * @param tied - Each transaction's tied total, by id.
 * @returns What comes off each, by its place in the list; shares without a tie are left out.
 */
function tiedCuts(
  shares: readonly GatheredShare[],
  tied: ReadonlyMap<string, bigint>,
): Map<number, bigint> {
  const own = new Map<string, number[]>();
  shares.forEach((share, at) => {
    if (share.memberId !== share.entry.paidByMemberId) return;
    own.set(share.entry.id, [...(own.get(share.entry.id) ?? []), at]);
  });
  const cuts = new Map<number, bigint>();
  for (const places of own.values()) {
    const first = shares[places[0] ?? -1];
    if (first === undefined) continue;
    const amounts = places.map((at) => shares[at]?.amount ?? 0n);
    allocateTied(amounts, tied.get(first.entry.id) ?? 0n).forEach((cut, index) => {
      const at = places[index];
      if (at !== undefined && cut !== 0n) cuts.set(at, cut);
    });
  }
  return cuts;
}
