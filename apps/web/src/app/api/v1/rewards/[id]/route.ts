// route.ts: PATCH and DELETE /api/v1/rewards/:id: changing a reward, taking it out of reach or bringing it back, and
// deleting it.

import { deleteReward, getDb, updateReward } from "@app/core";
import {
  rewardParamsSchema,
  rewardUpdateSchema,
  type Reward,
  type RewardUpdate,
} from "@app/shared";
import { defineRoute, noContent } from "@/server/route";

export const dynamic = "force-dynamic";

interface Params {
  id: string;
}

/**
 * Changes a reward; `memberIds` sent is the whole set. For adults and admins, or a display with an adult's PIN; 404
 * for an unknown or deleted reward; 422 `unknown_member` or `unknown_photo`; 400 for a bad body.
 */
export const PATCH = defineRoute<RewardUpdate, undefined, Params>({
  method: "PATCH",
  auth: "required",
  params: rewardParamsSchema,
  body: rewardUpdateSchema,
  handler: ({ principal, params, body }): Promise<Reward> =>
    updateReward(getDb(), principal, params.id, body),
});

/**
 * Deletes a reward and answers 204. For whoever may delete records (403 for a child, the contributor, and a display
 * without a PIN); 404 for an unknown or deleted reward.
 */
export const DELETE = defineRoute<undefined, undefined, Params>({
  method: "DELETE",
  auth: "required",
  params: rewardParamsSchema,
  handler: async ({ principal, params }) => {
    await deleteReward(getDb(), principal, params.id);
    return noContent();
  },
});
