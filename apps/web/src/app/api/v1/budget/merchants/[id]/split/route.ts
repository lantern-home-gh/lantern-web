// route.ts: PUT /api/v1/budget/merchants/:id/split: the signed-in adult's own split for a merchant.

import { getDb, setMerchantSplit } from "@app/core";
import { budgetMerchantSplitBodySchema, type BudgetMerchant } from "@app/shared";
import * as z from "zod";
import { defineRoute } from "@/server/route";

export const dynamic = "force-dynamic";

interface Params {
  id: string;
}

/** Path parameters: the merchant. */
const paramsSchema = z.object({ id: z.uuid() });

/**
 * Sets the caller's own split for the merchant, null for none, and answers with the merchant (BUD-9). Nobody else sees
 * it. 403 for a child, the contributor, and every display; 404 for an unknown merchant; 409 `budget_off`; 422
 * `not_an_adult`.
 */
export const PUT = defineRoute<z.infer<typeof budgetMerchantSplitBodySchema>, undefined, Params>({
  method: "PUT",
  plan: "budget",
  auth: "required",
  params: paramsSchema,
  body: budgetMerchantSplitBodySchema,
  handler: ({ principal, params, body }): Promise<BudgetMerchant> =>
    setMerchantSplit(getDb(), principal, params.id, body.split),
});
