// route.ts: GET /api/v1/budgets/:id/year?year=: a budget's year as the spreadsheet's annual tab shows it, or the
// Household view's with `household` for the id.

import { budgetYear, getDb } from "@app/core";
import {
  budgetViewIdSchema,
  budgetYearQuerySchema,
  type BudgetYear,
  type BudgetYearQuery,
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
 * Answers with the year's figures: each category's months, total, average over the months with data, annual plan, and
 * % of plan, left over by month and its running total, and the savings rate (BUD-6). Who may: as the month's read.
 */
export const GET = defineRoute<undefined, BudgetYearQuery, Params>({
  method: "GET",
  plan: "budget",
  auth: "required",
  params: paramsSchema,
  query: budgetYearQuerySchema,
  handler: async ({ principal, params, query }): Promise<BudgetYear> => ({
    year: query.year,
    ...(await budgetYear(getDb(), principal, params.id, query.year)),
  }),
});
