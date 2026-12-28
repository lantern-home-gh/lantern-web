// columns.ts: the Rewards screen's choices, as plain functions: which rewards show in a member's column, who may ask
// for a reward for whom or save for it, and the order requests are answered in.

import type { MemberRole, Redemption, Reward } from "@app/shared";
import type { Surface } from "@/lib/navigation";

/**
 * The rewards in a member's column: those for them (or for everyone), in reach or sold out, in the catalog's order
 * (cheapest first). One taken out of reach stays off the screen until it's back, except for those who change rewards,
 * who see it faded, to bring it back.
 *
 * @param rewards - The catalog.
 * @param memberId - The column's member.
 * @param withInactive - Whether to show those out of reach too.
 * @returns The rewards to show.
 */
export function rewardsFor(
  rewards: readonly Reward[],
  memberId: string,
  withInactive = false,
): Reward[] {
  return rewards.filter(
    (reward) =>
      (reward.active || withInactive) &&
      (reward.memberIds.length === 0 || reward.memberIds.includes(memberId)),
  );
}

/**
 * The requests still waiting, as a set of `memberId/rewardId`, for the cards' Requested state.
 *
 * @param redemptions - The waiting requests.
 * @returns Their keys.
 */
export function waitingKeys(redemptions: readonly Redemption[]): ReadonlySet<string> {
  return new Set(
    redemptions
      .filter((redemption) => redemption.status === "requested")
      .map((redemption) => `${redemption.memberId}/${redemption.rewardId}`),
  );
}

/**
 * Whether the person at the screen may ask for a reward in a member's column (MEM-1's `rewards.request`): a display
 * for anyone, credited to the column; an adult or admin for anyone; a child only in their own column.
 *
 * @param surface - The app or a display.
 * @param role - The signed-in member's role, in the app.
 * @param selfId - The signed-in member, in the app.
 * @param memberId - The column's member.
 * @returns True when Request should show.
 */
export function mayRequest(
  surface: Surface,
  role: MemberRole | null | undefined,
  selfId: string | null | undefined,
  memberId: string,
): boolean {
  if (surface === "display") return true;
  if (role === "admin" || role === "adult") return true;
  return role === "child" && selfId === memberId;
}

/**
 * Whether a reward's card offers Save for this in a member's column (RWD-5): where the person may ask for it, and only
 * while it's in reach. One taken out of reach shows only to those changing rewards, to bring it back, and can't be
 * asked for, so it isn't offered as a goal; unless it's the member's goal already, which the press then unpins.
 *
 * @param reward - The reward.
 * @param asks - Whether the person may ask for rewards in the column (`mayRequest`).
 * @param pinned - Whether it's the column's member's goal now.
 * @returns True when Save for this should show.
 */
export function maySaveFor(
  reward: Pick<Reward, "active">,
  asks: boolean,
  pinned: boolean,
): boolean {
  return asks && (reward.active || pinned);
}

/**
 * Requests in the order they were asked, the first asked first, as a queue answers them; the server reads newest
 * first.
 *
 * @param redemptions - The requests.
 * @returns A new list, oldest first.
 */
export function oldestFirst(redemptions: readonly Redemption[]): Redemption[] {
  return [...redemptions].sort(
    (a, b) => a.requestedAt.epochMilliseconds - b.requestedAt.epochMilliseconds,
  );
}
