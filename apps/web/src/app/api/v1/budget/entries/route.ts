// route.ts: POST /api/v1/budget/entries: adding a transaction the signed-in adult paid or received.

import { createBudgetEntry, getDb } from "@app/core";
import { newBudgetEntrySchema, type NewBudgetEntry } from "@app/shared";
import { defineRoute, json } from "@/server/route";

export const dynamic = "force-dynamic";

/**
 * Adds the transaction, whole in the caller's own budget, and answers 201 with it, or 200 with the transaction as it
 * is for an id already used, so the offline queue's replay adds nothing twice (BUD-3). Admins and adults only (403
 * otherwise); 404 for an unknown category; 409 `budget_off`, or `exists` for an id someone else's or a deleted
 * transaction has; 422 `archived_category`.
 */
export const POST = defineRoute<NewBudgetEntry>({
  method: "POST",
  plan: "budget",
  auth: "required",
  body: newBudgetEntrySchema,
  handler: async ({ principal, body }) => {
    const { entry, created } = await createBudgetEntry(getDb(), principal, body);
    return json(entry, created ? 201 : 200);
  },
});
