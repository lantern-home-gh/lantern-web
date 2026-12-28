// route.ts: PUT /api/v1/budget/ties: an adult ties an income to the expense it pays back.

import { getDb, tieBudgetEntries } from "@app/core";
import { budgetTieBodySchema, type BudgetTieBody } from "@app/shared";
import { defineRoute, noContent } from "@/server/route";

export const dynamic = "force-dynamic";

/**
 * Ties the income to the expense and answers 204 (BUD-10); tying them again changes nothing. The adult who paid both:
 * 404 for a transaction that isn't theirs, 403 `payer_only` for one they only have a share of, and 403 for anyone
 * the budget isn't for; 409 `budget_off` and `already_tied`; 422 `tie_kinds` and `tie_amount`. Side effects: as
 * tieBudgetEntries (audited, a `budget_entry` notice).
 */
export const PUT = defineRoute<BudgetTieBody>({
  method: "PUT",
  plan: "budget",
  auth: "required",
  body: budgetTieBodySchema,
  handler: async ({ principal, body }) => {
    await tieBudgetEntries(getDb(), principal, body);
    return noContent();
  },
});
