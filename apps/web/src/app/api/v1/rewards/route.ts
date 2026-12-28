// route.ts: GET and POST /api/v1/rewards: the household's reward catalog, and adding a reward.

import { createReward, getDb, listRewards } from "@app/core";
import { newRewardSchema, type NewReward, type Reward } from "@app/shared";
import { defineRoute, json } from "@/server/route";

export const dynamic = "force-dynamic";

/** The live rewards, cheapest first, those out of reach too. Every member but the contributor, and every display. */
export const GET = defineRoute({
  method: "GET",
  auth: "required",
  handler: ({ principal }): Promise<Reward[]> => listRewards(getDb(), principal),
});

/**
 * Adds a reward and answers 201. For adults and admins, or a display with an adult's PIN (403 otherwise); 409
 * `exists` for an id already used; 422 `unknown_member` or `unknown_photo`; 400 for a bad body.
 */
export const POST = defineRoute<NewReward>({
  method: "POST",
  auth: "required",
  body: newRewardSchema,
  handler: async ({ principal, body }) => json(await createReward(getDb(), principal, body), 201),
});
