// route.ts: DELETE /api/v1/budget/merchants/:id/aliases/:aliasId: forgetting a payee the signed-in adult taught.

import { forgetAlias, getDb } from "@app/core";
import type { BudgetMerchant } from "@app/shared";
import * as z from "zod";
import { defineRoute } from "@/server/route";

export const dynamic = "force-dynamic";

interface Params {
  id: string;
  aliasId: string;
}

/** Path parameters: the merchant and the alias. */
const paramsSchema = z.object({ id: z.uuid(), aliasId: z.uuid() });

/**
 * Forgets one of the caller's own learned aliases and answers with the merchant (BUD-9, #1830). Anyone else's, a typed
 * pattern, or none answers 404, so nobody learns that another adult taught one. 403 for a child, the contributor, and
 * every display; 409 `budget_off`.
 */
export const DELETE = defineRoute<undefined, undefined, Params>({
  method: "DELETE",
  plan: "budget",
  auth: "required",
  params: paramsSchema,
  handler: ({ principal, params }): Promise<BudgetMerchant> =>
    forgetAlias(getDb(), principal, params.id, params.aliasId),
});
