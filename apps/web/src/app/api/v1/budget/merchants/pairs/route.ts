// route.ts: GET and POST /api/v1/budget/merchants/pairs: the merchants marked not the same, and marking two.

import { getDb, listMerchantPairs, markNotSame } from "@app/core";
import { budgetMerchantNotSameSchema, type BudgetMerchantPairsResponse } from "@app/shared";
import type * as z from "zod";
import { defineRoute, noContent } from "@/server/route";

export const dynamic = "force-dynamic";

/**
 * Answers with every pair of merchants marked not the same (BUD-9, #1830), which the Merchants page leaves out of its
 * suggested merges. Adults and admins only: 403 for a child, the contributor, and every display; 409 `budget_off`.
 */
export const GET = defineRoute({
  method: "GET",
  plan: "budget",
  auth: "required",
  handler: async ({ principal }): Promise<BudgetMerchantPairsResponse> => ({
    pairs: await listMerchantPairs(getDb(), principal),
  }),
});

/**
 * Marks two merchants not the same and answers 204; marking them again changes nothing. Who may: as GET. 404 for
 * either unknown; 422 `same_merchant`.
 */
export const POST = defineRoute<z.infer<typeof budgetMerchantNotSameSchema>>({
  method: "POST",
  plan: "budget",
  auth: "required",
  body: budgetMerchantNotSameSchema,
  handler: async ({ principal, body }) => {
    await markNotSame(getDb(), principal, body.merchantIds);
    return noContent();
  },
});
