// route.ts: PUT /api/v1/budgets/:id/plan/:categoryId: setting or clearing a category's planned amount, every month or
// for one month.

import { getDb, setBudgetPlan } from "@app/core";
import { budgetPlanBodySchema, type BudgetPlan, type BudgetPlanBody } from "@app/shared";
import * as z from "zod";
import { defineRoute } from "@/server/route";

export const dynamic = "force-dynamic";

interface Params {
  id: string;
  categoryId: string;
}

/** Path parameters: the budget and the category. */
const paramsSchema = z.object({ id: z.uuid(), categoryId: z.uuid() });

/**
 * Sets the amount (null clears it, so a month falls back to every month) and answers with that month's plan (BUD-2).
 * The budget's owner only: 403 `read_only` for an adult it's shared with, 404 for anyone else and for an unknown
 * category; 422 `archived_category` or `expression_mismatch`; 409 `budget_off`.
 */
export const PUT = defineRoute<BudgetPlanBody, undefined, Params>({
  method: "PUT",
  plan: "budget",
  auth: "required",
  params: paramsSchema,
  body: budgetPlanBodySchema,
  handler: ({ principal, params, body }): Promise<BudgetPlan> =>
    setBudgetPlan(getDb(), principal, params.id, params.categoryId, body),
});
