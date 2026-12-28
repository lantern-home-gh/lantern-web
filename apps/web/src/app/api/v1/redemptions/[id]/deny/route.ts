// route.ts: POST /api/v1/redemptions/:id/deny: denying a reward request.

import { denyRedemption, getDb } from "@app/core";
import { redemptionParamsSchema, type Redemption } from "@app/shared";
import { tellRewardAnswered } from "@/server/reward-notices";
import { defineRoute } from "@/server/route";

export const dynamic = "force-dynamic";

interface Params {
  id: string;
}

/**
 * Denies the request; nothing was spent. For adults and admins, or a display with an adult's PIN; 404 for an unknown
 * request; 409 `already_decided`.
 * Side effects: then a push to the member who asked, when their devices have reward decisions on (APP-4).
 */
export const POST = defineRoute<undefined, undefined, Params>({
  method: "POST",
  auth: "required",
  params: redemptionParamsSchema,
  handler: async ({ principal, params }): Promise<Redemption> => {
    const redemption = await denyRedemption(getDb(), principal, params.id);
    await tellRewardAnswered(principal, redemption);
    return redemption;
  },
});
