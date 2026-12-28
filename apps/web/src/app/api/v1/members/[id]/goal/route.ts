// route.ts: PUT and DELETE /api/v1/members/:id/goal: pinning the reward a member is saving for, and unpinning it.

import { clearSavingsGoal, getDb, setSavingsGoal } from "@app/core";
import { savingsGoalBodySchema, type SavingsGoal, type SavingsGoalBody } from "@app/shared";
import * as z from "zod";
import { defineRoute, noContent } from "@/server/route";

export const dynamic = "force-dynamic";

interface Params {
  id: string;
}

/** Path parameters: the member. */
const paramsSchema = z.object({ id: z.uuid() });

/**
 * Pins the reward as the member's goal, in place of any before it, and answers with it. For the member themselves, an
 * adult or admin, or a display (403 for a child pinning someone else's, and the contributor); 404 for an unknown or
 * deleted reward; 409 `points_off`; 422 `not_eligible`.
 */
export const PUT = defineRoute<SavingsGoalBody, undefined, Params>({
  method: "PUT",
  auth: "required",
  params: paramsSchema,
  body: savingsGoalBodySchema,
  handler: ({ principal, params, body }): Promise<SavingsGoal> =>
    setSavingsGoal(getDb(), principal, params.id, body.rewardId),
});

/** Unpins the member's goal and answers 204, whether or not there was one. Who may: as PUT. */
export const DELETE = defineRoute<undefined, undefined, Params>({
  method: "DELETE",
  auth: "required",
  params: paramsSchema,
  handler: async ({ principal, params }) => {
    await clearSavingsGoal(getDb(), principal, params.id);
    return noContent();
  },
});
