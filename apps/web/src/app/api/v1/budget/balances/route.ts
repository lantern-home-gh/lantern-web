// route.ts: GET /api/v1/budget/balances: what the signed-in adult and each other adult owe each other from splits.

import { getDb, listBalances } from "@app/core";
import type { BudgetBalancesResponse } from "@app/shared";
import { defineRoute } from "@/server/route";

export const dynamic = "force-dynamic";

/**
 * Answers with the caller's balance with each adult they share costs with, and the splits and repayments behind it
 * (BUD-5). Only the two adults in a balance see it. Admins and adults only (403 otherwise); 409 `budget_off`.
 */
export const GET = defineRoute({
  method: "GET",
  plan: "budget",
  auth: "required",
  handler: async ({ principal }): Promise<BudgetBalancesResponse> => ({
    balances: await listBalances(getDb(), principal),
  }),
});
