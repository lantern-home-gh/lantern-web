// route.ts: POST /api/v1/budget/merchants/:id/merge: merging a merchant into another, which is kept.

import { getDb, mergeMerchant } from "@app/core";
import { budgetMerchantMergeSchema, type BudgetMerchant } from "@app/shared";
import * as z from "zod";
import { defineRoute } from "@/server/route";

export const dynamic = "force-dynamic";

interface Params {
  id: string;
}

/** Path parameters: the merchant merged away. */
const paramsSchema = z.object({ id: z.uuid() });

/**
 * Merges the merchant into `into` and answers with the merchant kept (BUD-9): its aliases and every adult's
 * transactions move, and the answer never says how many. 403 for a child, the contributor, and every display; 404 for
 * either unknown; 409 `budget_off`; 422 `same_merchant`.
 */
export const POST = defineRoute<z.infer<typeof budgetMerchantMergeSchema>, undefined, Params>({
  method: "POST",
  plan: "budget",
  auth: "required",
  params: paramsSchema,
  body: budgetMerchantMergeSchema,
  handler: ({ principal, params, body }): Promise<BudgetMerchant> =>
    mergeMerchant(getDb(), principal, params.id, body.into),
});
