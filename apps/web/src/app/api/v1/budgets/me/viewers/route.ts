// route.ts: PUT /api/v1/budgets/me/viewers: the adults the signed-in adult shares their own budget with, read only.

import { getDb, setBudgetViewers } from "@app/core";
import { budgetViewersBodySchema, type BudgetSummary } from "@app/shared";
import { defineRoute } from "@/server/route";

export const dynamic = "force-dynamic";

/**
 * Replaces the adults the budget is shared with and answers with the budget (BUD-1). Who may: as GET /budgets; 422
 * `own_budget` for the owner themselves and `not_an_adult` for anyone who isn't an active adult or admin.
 */
export const PUT = defineRoute({
  method: "PUT",
  plan: "budget",
  auth: "required",
  body: budgetViewersBodySchema,
  handler: ({ principal, body }): Promise<BudgetSummary> =>
    setBudgetViewers(getDb(), principal, body.memberIds),
});
