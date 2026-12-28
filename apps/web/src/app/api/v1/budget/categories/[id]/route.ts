// route.ts: PATCH and DELETE /api/v1/budget/categories/:id: changing a budget category, and deleting or archiving it.

import { deleteBudgetCategory, getDb, updateBudgetCategory } from "@app/core";
import {
  budgetCategoryPatchSchema,
  type BudgetCategory,
  type BudgetCategoryDeleteResponse,
  type BudgetCategoryPatch,
} from "@app/shared";
import * as z from "zod";
import { defineRoute } from "@/server/route";

export const dynamic = "force-dynamic";

interface Params {
  id: string;
}

/** Path parameters: the category. */
const paramsSchema = z.object({ id: z.uuid() });

/**
 * Renames, re-emojis, moves, archives, or brings back a category, and answers with it (BUD-2). Admins and adults only
 * (403 otherwise); 404 for an unknown category; 409 `budget_off`.
 */
export const PATCH = defineRoute<BudgetCategoryPatch, undefined, Params>({
  method: "PATCH",
  plan: "budget",
  auth: "required",
  params: paramsSchema,
  body: budgetCategoryPatchSchema,
  handler: ({ principal, params, body }): Promise<BudgetCategory> =>
    updateBudgetCategory(getDb(), principal, params.id, body),
});

/**
 * Deletes a category nothing is filed under, or archives one with transactions, and says which. Who may: as PATCH.
 */
export const DELETE = defineRoute<undefined, undefined, Params>({
  method: "DELETE",
  plan: "budget",
  auth: "required",
  params: paramsSchema,
  handler: ({ principal, params }): Promise<BudgetCategoryDeleteResponse> =>
    deleteBudgetCategory(getDb(), principal, params.id),
});
