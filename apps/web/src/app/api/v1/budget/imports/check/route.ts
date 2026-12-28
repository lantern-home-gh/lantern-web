// route.ts: POST /api/v1/budget/imports/check: a statement's lines checked before importing, for the preview to mark
// those imported before and those that may be a transaction entered another way.

import { checkImport, getDb } from "@app/core";
import {
  budgetImportCheckSchema,
  type BudgetImportCheck,
  type BudgetImportCheckResponse,
} from "@app/shared";
import { defineRoute } from "@/server/route";

export const dynamic = "force-dynamic";

/**
 * Answers with a result per line, in order: whether it was imported into the account before, and the caller's
 * transaction it may be (BUD-7). Writes nothing; a POST only for the size of its body. Admins and adults only (403
 * otherwise); 404 for an account not the caller's; 409 `budget_off`.
 */
export const POST = defineRoute<BudgetImportCheck>({
  method: "POST",
  plan: "budget",
  auth: "required",
  body: budgetImportCheckSchema,
  handler: ({ principal, body }): Promise<BudgetImportCheckResponse> =>
    checkImport(getDb(), principal, body),
});
