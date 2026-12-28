// plan.ts: an adult's plan: the amount they plan per category, every month or for one month only, read for a month and
// written by the budget's owner.

// A month's own amount overrides the every-month one for that month alone, as a budget spreadsheet's month tab types
// over its setup tab (BUD-2). Amounts are stored with the arithmetic typed for them, which must read back to the same
// amount in the household's currency and locale, so what the field shows again is what was saved.

import {
  nowInstant,
  readAmount,
  Temporal,
  type BudgetPlan,
  type BudgetPlanBody,
  type BudgetPlanRow,
} from "@app/shared";
import { recordAudit } from "../audit";
import { publishChange } from "../changes/notify";
import type { Db } from "../db";
import { fromPlainDate } from "../db/dates";
import { ForbiddenError, NotFoundError, ValidationFailedError } from "../errors";
import { getHousehold } from "../household/household";
import type { Principal } from "../principal";
import { budgetAccess } from "./access";

/**
 * A budget's plan for one month: each category with a plan, its amount that month, and the two amounts behind it.
 *
 * @param db - The database.
 * @param principal - The budget's owner or an adult it's shared with.
 * @param budgetId - The budget.
 * @param month - The month.
 * @returns The plan, ordered as the categories are.
 * @throws As budgetAccess: ForbiddenError, ConflictError `budget_off`, NotFoundError.
 */
export async function getBudgetPlan(
  db: Db,
  principal: Principal,
  budgetId: string,
  month: Temporal.PlainYearMonth,
): Promise<BudgetPlan> {
  await budgetAccess(db, principal, budgetId);
  const first = fromPlainDate(month.toPlainDate({ day: 1 }));
  const rows = await db.budgetPlan.findMany({
    where: { budgetId, OR: [{ month: null }, { month: first }] },
    orderBy: [{ category: { kind: "asc" } }, { category: { sortOrder: "asc" } }],
  });
  const byCategory = new Map<string, BudgetPlanRow>();
  for (const row of rows) {
    const entry = byCategory.get(row.categoryId) ?? {
      categoryId: row.categoryId,
      amount: 0,
      everyMonth: null,
      month: null,
    };
    const part = { amount: Number(row.amount), expression: row.expression };
    const next = row.month === null ? { ...entry, everyMonth: part } : { ...entry, month: part };
    byCategory.set(row.categoryId, {
      ...next,
      amount: (next.month ?? next.everyMonth)?.amount ?? 0,
    });
  }
  return { month, plans: [...byCategory.values()] };
}

/**
 * Sets or clears one category's planned amount, every month or for one month (BUD-2).
 *
 * @param db - The database.
 * @param principal - The budget's owner.
 * @param budgetId - The budget.
 * @param categoryId - The category.
 * @param body - The amount in minor units (null clears it), the arithmetic typed for it, and the month (null for
 *   every month).
 * @returns The budget's plan for that month, or for this month when the every-month amount changed.
 * @throws As budgetAccess; ForbiddenError `read_only` for an adult it's shared with; NotFoundError for an unknown
 *   category; ValidationFailedError `archived_category`, or `expression_mismatch` for arithmetic that doesn't read
 *   back to the amount.
 * Side effects: writes or deletes a `budget_plan` row; audits `budget.plan`; publishes a `budget` notice.
 */
export async function setBudgetPlan(
  db: Db,
  principal: Principal,
  budgetId: string,
  categoryId: string,
  body: BudgetPlanBody,
): Promise<BudgetPlan> {
  const access = await budgetAccess(db, principal, budgetId);
  if (access.role !== "owner") {
    throw new ForbiddenError("A budget shared with you is read only.", "read_only");
  }
  const household = await getHousehold(db);
  if (body.amount !== null && body.expression !== null && household !== null) {
    const read = readAmount(body.expression, {
      currency: household.settings.budgetCurrency ?? "USD",
      locale: household.locale,
    });
    if (!read.ok || read.minor !== BigInt(body.amount)) {
      throw new ValidationFailedError(
        "The arithmetic doesn't come to the amount.",
        "expression_mismatch",
      );
    }
  }
  const month = body.month === null ? null : fromPlainDate(body.month.toPlainDate({ day: 1 }));
  await db.$transaction(async (tx) => {
    // Locked, so two saves of the same budget's plan run one after the other: the unique key holds either way, but a
    // find-then-write would otherwise race to a conflict.
    await tx.$queryRaw`SELECT "id" FROM "budget" WHERE "id" = ${budgetId}::uuid FOR UPDATE`;
    const category = await tx.budgetCategory.findUnique({ where: { id: categoryId } });
    if (category === null) throw new NotFoundError("There is no such category.");
    if (category.archivedAt !== null && body.amount !== null) {
      throw new ValidationFailedError("That category is archived.", "archived_category");
    }
    const existing = await tx.budgetPlan.findFirst({ where: { budgetId, categoryId, month } });
    if (body.amount === null) {
      if (existing !== null) await tx.budgetPlan.delete({ where: { id: existing.id } });
    } else {
      const data = { amount: BigInt(body.amount), expression: body.expression };
      if (existing === null) {
        await tx.budgetPlan.create({ data: { budgetId, categoryId, month, ...data } });
      } else {
        await tx.budgetPlan.update({ where: { id: existing.id }, data });
      }
    }
    await recordAudit(tx, {
      principal,
      action: "budget.plan",
      entity: "budget",
      entityId: budgetId,
      diff: {
        categoryId,
        month: body.month?.toString() ?? null,
        amount: body.amount,
        expression: body.expression,
      },
    });
    await publishChange(tx, ["budget"], [budgetId]);
  });
  return getBudgetPlan(db, principal, budgetId, body.month ?? currentMonth(household?.timezone));
}

/**
 * This month on the household's clock.
 *
 * @param timeZone - The household's zone; UTC before setup.
 * @returns The month.
 */
function currentMonth(timeZone = "UTC"): Temporal.PlainYearMonth {
  return nowInstant().toZonedDateTimeISO(timeZone).toPlainDate().toPlainYearMonth();
}
