// route.ts: DELETE /api/v1/budget/ties/:id?with=: an adult unties a transaction from one other side, or from every one,
// from either side.

import { getDb, untieBudgetEntry } from "@app/core";
import { budgetUntieQuerySchema, type BudgetUntieQuery } from "@app/shared";
import * as z from "zod";
import { defineRoute, noContent } from "@/server/route";

export const dynamic = "force-dynamic";

interface Params {
  id: string;
}

/** Path parameters: the income or the expense. */
const paramsSchema = z.object({ id: z.uuid() });

/**
 * Unties the transaction from the other side named by `with`, or from every side without it, and answers 204 (BUD-10);
 * what's untied stays so. The adult who paid it: 404 for one that isn't theirs, 403 `payer_only` for one they only
 * have a share of; 409 `budget_off`. Side effects: as untieBudgetEntry (audited, a `budget_entry` notice).
 */
export const DELETE = defineRoute<undefined, BudgetUntieQuery, Params>({
  method: "DELETE",
  plan: "budget",
  auth: "required",
  params: paramsSchema,
  query: budgetUntieQuerySchema,
  handler: async ({ principal, params, query }) => {
    await untieBudgetEntry(getDb(), principal, params.id, query.with);
    return noContent();
  },
});
