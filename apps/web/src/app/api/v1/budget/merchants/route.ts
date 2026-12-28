// route.ts: GET and POST /api/v1/budget/merchants: the household's merchants, and adding one.

import { createMerchant, getDb, listMerchants } from "@app/core";
import {
  newBudgetMerchantSchema,
  type BudgetMerchantsResponse,
  type NewBudgetMerchant,
} from "@app/shared";
import { defineRoute, json } from "@/server/route";

export const dynamic = "force-dynamic";

/**
 * Answers with the household's merchants by name, archived ones too, each with its typed aliases and the learned ones
 * the caller taught, its proportions, and the caller's own split (BUD-9). Never a count or a total. Adults and admins
 * only: 403 for a child, the contributor, and every display, elevated or not; 409 `budget_off`.
 */
export const GET = defineRoute({
  method: "GET",
  plan: "budget",
  auth: "required",
  handler: async ({ principal }): Promise<BudgetMerchantsResponse> => ({
    merchants: await listMerchants(getDb(), principal),
  }),
});

/**
 * Adds a merchant and answers 201 with it (BUD-9). Who may: as GET. 404 for an unknown category; 409 `merchant_exists`
 * for a name taken ignoring case, or `alias_exists` for a pattern another merchant has; 422 `invalid_pattern`,
 * `archived_category`, `shares_total`, `repeated_category`, `mixed_kinds`, or `not_an_adult`.
 */
export const POST = defineRoute<NewBudgetMerchant>({
  method: "POST",
  plan: "budget",
  auth: "required",
  body: newBudgetMerchantSchema,
  handler: async ({ principal, body }) => json(await createMerchant(getDb(), principal, body), 201),
});
