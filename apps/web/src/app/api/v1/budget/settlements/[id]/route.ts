// route.ts: DELETE /api/v1/budget/settlements/:id: taking back a repayment recorded by mistake.

import { deleteSettlement, getDb } from "@app/core";
import * as z from "zod";
import { defineRoute, noContent } from "@/server/route";

export const dynamic = "force-dynamic";

interface Params {
  id: string;
}

/** Path parameters: the settlement. */
const paramsSchema = z.object({ id: z.uuid() });

/**
 * Deletes the repayment softly and answers 204, a second time too (BUD-5). Either of its two adults: 404 for anyone
 * else; 409 `budget_off`.
 */
export const DELETE = defineRoute<undefined, undefined, Params>({
  method: "DELETE",
  plan: "budget",
  auth: "required",
  params: paramsSchema,
  handler: async ({ principal, params }) => {
    await deleteSettlement(getDb(), principal, params.id);
    return noContent();
  },
});
