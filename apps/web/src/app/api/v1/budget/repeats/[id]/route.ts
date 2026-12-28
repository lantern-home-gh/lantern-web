// route.ts: PATCH and DELETE /api/v1/budget/repeats/:id: changing a monthly repeat's copies to come, and stopping it.

import { getDb, stopRepeat, updateRepeat } from "@app/core";
import { budgetRepeatPatchSchema, type BudgetRepeat, type BudgetRepeatPatch } from "@app/shared";
import * as z from "zod";
import { defineRoute, noContent } from "@/server/route";

export const dynamic = "force-dynamic";

interface Params {
  id: string;
}

/** Path parameters: the repeat. */
const paramsSchema = z.object({ id: z.uuid() });

/**
 * Sets the repeat's day of the month or its copy for the months still to come and answers with it (BUD-3). Its payer
 * only: 404 for anyone else and a stopped repeat; 409 `budget_off`; 422 as POST /budget/repeats.
 */
export const PATCH = defineRoute<BudgetRepeatPatch, undefined, Params>({
  method: "PATCH",
  plan: "budget",
  auth: "required",
  params: paramsSchema,
  body: budgetRepeatPatchSchema,
  handler: ({ principal, params, body }): Promise<BudgetRepeat> =>
    updateRepeat(getDb(), principal, params.id, body),
});

/** Stops the repeat and answers 204, a second time too; the copies already added stay. Who may: as PATCH. */
export const DELETE = defineRoute<undefined, undefined, Params>({
  method: "DELETE",
  plan: "budget",
  auth: "required",
  params: paramsSchema,
  handler: async ({ principal, params }) => {
    await stopRepeat(getDb(), principal, params.id);
    return noContent();
  },
});
