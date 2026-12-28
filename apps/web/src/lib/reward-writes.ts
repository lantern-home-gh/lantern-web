// reward-writes.ts: asking for a reward, an adult's answers, the editor's writes, and savings goals, all online: each
// depends on the balance or on what the server allows, so none queues.

import {
  apiFetch,
  redemptionSchema,
  rewardSchema,
  savingsGoalSchema,
  type NewReward,
  type RewardUpdate,
} from "@app/shared";
import * as z from "zod";
import { useApiMutation } from "./api-mutation";
import { createOnce } from "./create-once";

/**
 * Asks for a reward for a member (`POST /rewards/:id/redemptions`). Refreshes the requests on success.
 *
 * @returns The mutation; its variables are the reward and the member.
 */
export function useRequestReward() {
  return useApiMutation(
    ({ rewardId, memberId }: { readonly rewardId: string; readonly memberId: string }, headers) =>
      apiFetch(redemptionSchema, `/rewards/${rewardId}/redemptions`, {
        method: "POST",
        body: { memberId },
        headers,
      }),
    ["redemption"],
  );
}

/**
 * An adult's answers to requests: `approve` (spending the points), `deny`, and `fulfil` (handing an approved reward
 * over). Each refreshes the requests, the rewards (a limit taken from), the points, and the days of chores, whose
 * columns carry the balances.
 *
 * @returns The three mutations; each takes the request's id.
 */
export function useRedemptionDecisions() {
  const decide =
    (action: "approve" | "deny" | "fulfil") =>
    ({ id }: { readonly id: string }, headers: Record<string, string>) =>
      apiFetch(redemptionSchema, `/redemptions/${id}/${action}`, { method: "POST", headers });
  const refreshes = ["redemption", "reward", "points", "chore"] as const;
  return {
    approve: useApiMutation(decide("approve"), refreshes),
    deny: useApiMutation(decide("deny"), refreshes),
    fulfil: useApiMutation(decide("fulfil"), refreshes),
  };
}

/**
 * The editor's writes: `create` (a new reward, with the id minted in the browser; one the server already has counts
 * as saved and answers null, `createOnce`), `update` (a reward's changed fields), and `remove` (a soft delete). Each
 * refreshes the rewards, and the days of chores, whose goals name them.
 *
 * @returns The three mutations.
 */
export function useRewardEdits() {
  const refreshes = ["reward", "chore"] as const;
  return {
    create: useApiMutation(
      (body: NewReward, headers) =>
        createOnce(apiFetch(rewardSchema, "/rewards", { method: "POST", body, headers })),
      refreshes,
    ),
    update: useApiMutation(
      ({ id, patch }: { readonly id: string; readonly patch: RewardUpdate }, headers) =>
        apiFetch(rewardSchema, `/rewards/${id}`, { method: "PATCH", body: patch, headers }),
      refreshes,
    ),
    remove: useApiMutation(
      ({ id }: { readonly id: string }, headers) =>
        apiFetch(z.undefined(), `/rewards/${id}`, { method: "DELETE", headers }),
      refreshes,
    ),
  };
}

/**
 * A member's savings goal, pinned (`PUT /members/:id/goal`) or unpinned (`DELETE`). Each refreshes the rewards and the
 * days of chores, which carry the goals.
 *
 * @returns `pin` and `unpin`.
 */
export function useGoalWrites() {
  const refreshes = ["reward", "chore"] as const;
  return {
    pin: useApiMutation(
      ({ memberId, rewardId }: { readonly memberId: string; readonly rewardId: string }, headers) =>
        apiFetch(savingsGoalSchema, `/members/${memberId}/goal`, {
          method: "PUT",
          body: { rewardId },
          headers,
        }),
      refreshes,
    ),
    unpin: useApiMutation(
      ({ memberId }: { readonly memberId: string }, headers) =>
        apiFetch(z.undefined(), `/members/${memberId}/goal`, { method: "DELETE", headers }),
      refreshes,
    ),
  };
}
