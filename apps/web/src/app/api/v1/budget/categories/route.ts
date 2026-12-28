// route.ts: GET and POST /api/v1/budget/categories: the household's budget categories, and adding one.

import { createBudgetCategory, getDb, listBudgetCategories } from "@app/core";
import {
  budgetCategoryCreateSchema,
  type BudgetCategoriesResponse,
  type BudgetCategoryCreate,
} from "@app/shared";
import { defineRoute, json } from "@/server/route";

export const dynamic = "force-dynamic";

/**
 * Answers with every category, archived ones too (BUD-2). Admins and adults only: 403 for a child, the contributor,
 * and every display; 409 `budget_off` while the budget is switched off.
 */
export const GET = defineRoute({
  method: "GET",
  plan: "budget",
  auth: "required",
  handler: async ({ principal }): Promise<BudgetCategoriesResponse> => ({
    categories: await listBudgetCategories(getDb(), principal),
  }),
});

/** Adds a category, last of its kind, and answers 201 with it. Who may: as GET. */
export const POST = defineRoute<BudgetCategoryCreate>({
  method: "POST",
  plan: "budget",
  auth: "required",
  body: budgetCategoryCreateSchema,
  handler: async ({ principal, body }) =>
    json(await createBudgetCategory(getDb(), principal, body), 201),
});
