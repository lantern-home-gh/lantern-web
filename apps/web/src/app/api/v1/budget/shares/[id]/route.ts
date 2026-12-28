// route.ts: PATCH /api/v1/budget/shares/:id: the adult a share counts for files it under another category.

import { getDb, refileShare } from "@app/core";
import { budgetShareRefileSchema, type BudgetEntry, type BudgetShareRefile } from "@app/shared";
import * as z from "zod";
import { defineRoute } from "@/server/route";

export const dynamic = "force-dynamic";

interface Params {
  id: string;
}

/** Path parameters: the share. */
const paramsSchema = z.object({ id: z.uuid() });

/**
 * Refiles one's own share and answers with the transaction as one's budget sees it (BUD-4). The share's own adult only:
 * 404 for anyone else, a deleted transaction, or an unknown category; 409 `budget_off`; 422 `archived_category`, or
 * `income_not_split` for an income category.
 */
export const PATCH = defineRoute<BudgetShareRefile, undefined, Params>({
  method: "PATCH",
  plan: "budget",
  auth: "required",
  params: paramsSchema,
  body: budgetShareRefileSchema,
  handler: ({ principal, params, body }): Promise<BudgetEntry> =>
    refileShare(getDb(), principal, params.id, body.categoryId),
});
