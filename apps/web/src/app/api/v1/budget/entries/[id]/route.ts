// route.ts: PATCH and DELETE /api/v1/budget/entries/:id: changing and deleting a transaction, the payer's alone.

import { deleteBudgetEntry, getDb, updateBudgetEntry } from "@app/core";
import { budgetEntryPatchSchema, type BudgetEntry, type BudgetEntryPatch } from "@app/shared";
import * as z from "zod";
import { defineRoute, noContent } from "@/server/route";

export const dynamic = "force-dynamic";

interface Params {
  id: string;
}

/** Path parameters: the transaction. */
const paramsSchema = z.object({ id: z.uuid() });

/**
 * Sets the transaction's day, total, payee, note, or category and answers with it (BUD-3). The payer only: 403
 * `payer_only` for someone with a share who didn't pay, 404 for anyone else and a deleted transaction; 409
 * `budget_off`; 422 `archived_category`.
 */
export const PATCH = defineRoute<BudgetEntryPatch, undefined, Params>({
  method: "PATCH",
  plan: "budget",
  auth: "required",
  params: paramsSchema,
  body: budgetEntryPatchSchema,
  handler: ({ principal, params, body }): Promise<BudgetEntry> =>
    updateBudgetEntry(getDb(), principal, params.id, body),
});

/** Deletes the transaction softly and answers 204, a second time too. Who may: as PATCH. */
export const DELETE = defineRoute<undefined, undefined, Params>({
  method: "DELETE",
  plan: "budget",
  auth: "required",
  params: paramsSchema,
  handler: async ({ principal, params }) => {
    await deleteBudgetEntry(getDb(), principal, params.id);
    return noContent();
  },
});
