// route.ts: PATCH /api/v1/budget/merchants/:id: renaming a merchant, archiving it or bringing it back, or replacing
// its typed patterns or its proportions.

import { getDb, updateMerchant } from "@app/core";
import {
  budgetMerchantPatchSchema,
  type BudgetMerchant,
  type BudgetMerchantPatch,
} from "@app/shared";
import * as z from "zod";
import { defineRoute } from "@/server/route";

export const dynamic = "force-dynamic";

interface Params {
  id: string;
}

/** Path parameters: the merchant. */
const paramsSchema = z.object({ id: z.uuid() });

/**
 * Changes the merchant and answers with it (BUD-9). Any adult or admin, as merchants are the household's: 403 for a
 * child, the contributor, and every display; 404 for an unknown merchant or category; 409 and 422 as POST
 * /budget/merchants.
 */
export const PATCH = defineRoute<BudgetMerchantPatch, undefined, Params>({
  method: "PATCH",
  plan: "budget",
  auth: "required",
  params: paramsSchema,
  body: budgetMerchantPatchSchema,
  handler: ({ principal, params, body }): Promise<BudgetMerchant> =>
    updateMerchant(getDb(), principal, params.id, body),
});
