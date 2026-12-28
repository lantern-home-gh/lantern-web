// route.ts: POST /api/v1/budget/settlements: recording a repayment between the signed-in adult and another.

import { createSettlement, getDb } from "@app/core";
import { newBudgetSettlementSchema, type NewBudgetSettlement } from "@app/shared";
import { defineRoute, json } from "@/server/route";

export const dynamic = "force-dynamic";

/**
 * Records the repayment, either way, and answers 201 with it, or 200 for an id already used, so a replay records it
 * once (BUD-5). Admins and adults only (403 otherwise); 409 `budget_off` or `exists`; 422 `not_party`, `same_member`,
 * or `not_an_adult`.
 */
export const POST = defineRoute<NewBudgetSettlement>({
  method: "POST",
  plan: "budget",
  auth: "required",
  body: newBudgetSettlementSchema,
  handler: async ({ principal, body }) => {
    const { settlement, created } = await createSettlement(getDb(), principal, body);
    return json(settlement, created ? 201 : 200);
  },
});
