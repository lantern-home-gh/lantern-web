// route.ts: POST /api/v1/rewards/:id/redemptions: a member asking for a reward.

import { getDb, requestReward } from "@app/core";
import { newRedemptionSchema, rewardParamsSchema, type NewRedemption } from "@app/shared";
import { tellRewardRequested } from "@/server/reward-notices";
import { defineRoute, json } from "@/server/route";

export const dynamic = "force-dynamic";

interface Params {
  id: string;
}

/**
 * Asks for the reward for the member named and answers 201; nothing is spent until an adult approves. For the member
 * themselves, an adult or admin, or a display (403 for a child asking for someone else, and the contributor); 404 for
 * an unknown or deleted reward; 409 `points_off`, `exists`, `unavailable`, `sold_out`, `already_requested`, or
 * `not_enough_points`; 422 `not_eligible`. Side effects: as requestReward, then a push to the adults whose devices have
 * reward requests on (APP-4).
 */
export const POST = defineRoute<NewRedemption, undefined, Params>({
  method: "POST",
  auth: "required",
  params: rewardParamsSchema,
  body: newRedemptionSchema,
  handler: async ({ principal, params, body }) => {
    const redemption = await requestReward(getDb(), principal, params.id, body);
    await tellRewardRequested(principal, redemption);
    return json(redemption, 201);
  },
});
