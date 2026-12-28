// route.ts: GET /api/v1/budgets/:id/plan?month=: a budget's plan for one month, for its owner and those it's shared with.

import { getBudgetPlan, getDb } from "@app/core";
import { budgetPlanQuerySchema, type BudgetPlan, type BudgetPlanQuery } from "@app/shared";
import * as z from "zod";
import { defineRoute } from "@/server/route";

export const dynamic = "force-dynamic";

interface Params {
  id: string;
}

/** Path parameters: the budget. */
const paramsSchema = z.object({ id: z.uuid() });

/**
 * Answers with each category's planned amount for the month, with the every-month amount and the month's own behind
 * it (BUD-2). For the budget's owner and the adults it's shared with: 403 for a child, the contributor, and displays;
 * 404 for anyone else; 409 `budget_off`.
 */
export const GET = defineRoute<undefined, BudgetPlanQuery, Params>({
  method: "GET",
  plan: "budget",
  auth: "required",
  params: paramsSchema,
  query: budgetPlanQuerySchema,
  handler: ({ principal, params, query }): Promise<BudgetPlan> =>
    getBudgetPlan(getDb(), principal, params.id, query.month),
});
