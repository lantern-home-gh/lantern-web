// route.ts: DELETE /api/v1/redemptions/:id: withdrawing a reward request that still waits.

import { getDb, withdrawRedemption } from "@app/core";
import { redemptionParamsSchema } from "@app/shared";
import { defineRoute, noContent } from "@/server/route";

export const dynamic = "force-dynamic";

interface Params {
  id: string;
}

/**
 * Withdraws the request and answers 204. For the member who asked, an adult or admin, or a display; 404 for an
 * unknown request; 409 `already_decided` once it's answered.
 */
export const DELETE = defineRoute<undefined, undefined, Params>({
  method: "DELETE",
  auth: "required",
  params: redemptionParamsSchema,
  handler: async ({ principal, params }) => {
    await withdrawRedemption(getDb(), principal, params.id);
    return noContent();
  },
});
