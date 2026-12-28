// route.ts: GET and POST /api/v1/budget/imports: the signed-in adult's statement accounts and past imports, and
// importing the lines chosen from a bank's CSV export.

import { createImport, getDb, listImports } from "@app/core";
import {
  newBudgetImportSchema,
  type BudgetImportsResponse,
  type NewBudgetImport,
} from "@app/shared";
import { defineRoute, json } from "@/server/route";

export const dynamic = "force-dynamic";

/**
 * Answers with the caller's accounts, by name, and their newest imports (BUD-7). Admins and adults only (403
 * otherwise); 409 `budget_off`.
 */
export const GET = defineRoute({
  method: "GET",
  plan: "budget",
  auth: "required",
  handler: ({ principal }): Promise<BudgetImportsResponse> => listImports(getDb(), principal),
});

/**
 * Imports the lines chosen as transactions in the caller's budget, skipping those imported before, and answers 201
 * with the import and its account (BUD-7). Admins and adults only (403 otherwise); 404 for an account not the
 * caller's or an unknown category; 409 `budget_off`; 422 `archived_category`, `shares_total`, `not_an_adult`, or
 * `income_not_split`.
 */
export const POST = defineRoute<NewBudgetImport>({
  method: "POST",
  plan: "budget",
  auth: "required",
  body: newBudgetImportSchema,
  handler: async ({ principal, body }) => json(await createImport(getDb(), principal, body), 201),
});
