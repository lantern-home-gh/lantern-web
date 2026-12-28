// route.ts: GET and POST /api/v1/budget/repeats: the signed-in adult's monthly repeats, and making one.

import { createRepeat, getDb, listRepeats } from "@app/core";
import {
  newBudgetRepeatSchema,
  type BudgetRepeatsResponse,
  type NewBudgetRepeat,
} from "@app/shared";
import { defineRoute, json } from "@/server/route";

export const dynamic = "force-dynamic";

/** Answers with the caller's repeats still going (BUD-3). Admins and adults only (403 otherwise); 409 `budget_off`. */
export const GET = defineRoute({
  method: "GET",
  plan: "budget",
  auth: "required",
  handler: async ({ principal }): Promise<BudgetRepeatsResponse> => ({
    repeats: await listRepeats(getDb(), principal),
  }),
});

/**
 * Makes a repeat the caller pays, its first copy in `startMonth`, and answers 201 with it, or 200 for an id already
 * used (BUD-3). Admins and adults only (403 otherwise); 404 for an unknown category; 409 `budget_off` or `exists`; 422
 * `archived_category`, `shares_total`, `not_an_adult`, or `income_not_split`.
 */
export const POST = defineRoute<NewBudgetRepeat>({
  method: "POST",
  plan: "budget",
  auth: "required",
  body: newBudgetRepeatSchema,
  handler: async ({ principal, body }) => {
    const { repeat, created } = await createRepeat(getDb(), principal, body);
    return json(repeat, created ? 201 : 200);
  },
});
