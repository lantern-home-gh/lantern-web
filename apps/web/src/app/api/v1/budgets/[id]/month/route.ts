// route.ts: GET /api/v1/budgets/:id/month?month=: a budget's month as the spreadsheet's month tab shows it, or the
// Household view's with `household` for the id.

import { budgetMonth, getDb } from "@app/core";
import {
  budgetMonthQuerySchema,
  budgetViewIdSchema,
  type BudgetMonth,
  type BudgetMonthQuery,
} from "@app/shared";
import * as z from "zod";
import { defineRoute } from "@/server/route";

export const dynamic = "force-dynamic";

interface Params {
  id: string;
}

/** Path parameters: the budget, or `household`. */
const paramsSchema = z.object({ id: budgetViewIdSchema });

/**
 * Answers with the month's figures: each category's plan, actual, difference, % used, and status, the totals, left
 * over, savings rate, and insights (BUD-6). For the budget's owner and the adults it's shared with; the Household view
 * for any adult, adding up their own budget and those shared with them. 403 for a child, the contributor, and
 * displays; 404 for anyone else; 409 `budget_off`.
 */
export const GET = defineRoute<undefined, BudgetMonthQuery, Params>({
  method: "GET",
  plan: "budget",
  auth: "required",
  params: paramsSchema,
  query: budgetMonthQuerySchema,
  handler: async ({ principal, params, query }): Promise<BudgetMonth> => ({
    month: query.month,
    ...(await budgetMonth(getDb(), principal, params.id, query.month)),
  }),
});
