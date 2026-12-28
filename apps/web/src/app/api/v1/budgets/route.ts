// route.ts: GET /api/v1/budgets: the budgets the signed-in adult may open, their own made the first time.

import { getDb, listBudgets } from "@app/core";
import type { BudgetsResponse } from "@app/shared";
import { defineRoute } from "@/server/route";

export const dynamic = "force-dynamic";

/**
 * Answers with the adult's own budget, then those shared with them (BUD-1). Admins and adults only: 403 for a child,
 * the contributor, and every display, elevated or not; 409 `budget_off` while the budget is switched off.
 */
export const GET = defineRoute({
  method: "GET",
  plan: "budget",
  auth: "required",
  handler: ({ principal }): Promise<BudgetsResponse> => listBudgets(getDb(), principal),
});
