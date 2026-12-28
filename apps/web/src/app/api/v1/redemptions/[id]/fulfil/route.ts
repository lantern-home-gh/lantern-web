// route.ts: POST /api/v1/redemptions/:id/fulfil: marking an approved reward as handed over.

import { fulfilRedemption, getDb } from "@app/core";
import { redemptionParamsSchema, type Redemption } from "@app/shared";
import { defineRoute } from "@/server/route";

export const dynamic = "force-dynamic";

interface Params {
  id: string;
}

/**
 * Marks the approved reward as handed over; again, it changes nothing. For adults and admins, or a display with an
 * adult's PIN; 404 for an unknown request; 409 `not_approved`.
 */
export const POST = defineRoute<undefined, undefined, Params>({
  method: "POST",
  auth: "required",
  params: redemptionParamsSchema,
  handler: ({ principal, params }): Promise<Redemption> =>
    fulfilRedemption(getDb(), principal, params.id),
});
