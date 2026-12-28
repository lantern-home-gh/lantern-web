// reward-state.ts: what a reward card offers a member, and how far a goal is, as plain functions the components and
// the screens share.

/**
 * Where a reward stands for one member:
 * - `available`: they can ask for it now;
 * - `short`: they need more points first (`short` says how many);
 * - `requested`: they've asked, and it waits for an adult;
 * - `soldOut`: none are left;
 * - `unavailable`: it's out of reach for now.
 */
export type RewardCardState =
  | { readonly kind: "available" }
  | { readonly kind: "short"; readonly short: number }
  | { readonly kind: "requested" }
  | { readonly kind: "soldOut" }
  | { readonly kind: "unavailable" };

/** What decides a reward card's state. */
export interface RewardStanding {
  readonly cost: number;
  readonly quantityRemaining: number | null;
  readonly active: boolean;
  /** The member's balance, which may be below zero. */
  readonly balance: number;
  /** Whether their request for it is waiting. */
  readonly requested: boolean;
}

/**
 * A reward card's state for a member. A waiting request shows first, since asking again is refused; a reward out of
 * reach or sold out shows that over what it costs.
 *
 * @param standing - The reward, the member's balance, and whether they've asked.
 * @returns The state.
 */
export function rewardCardState(standing: RewardStanding): RewardCardState {
  if (standing.requested) return { kind: "requested" };
  if (!standing.active) return { kind: "unavailable" };
  if (standing.quantityRemaining === 0) return { kind: "soldOut" };
  if (standing.balance < standing.cost) {
    return { kind: "short", short: standing.cost - standing.balance };
  }
  return { kind: "available" };
}

/** How far a member is toward a goal. */
export interface GoalProgressValue {
  /** Points counted toward it: the balance, from zero up to the cost. */
  readonly saved: number;
  /** From 0 to 100, rounded down, so a bar reads full only once it's reached. */
  readonly percent: number;
  /** Whether they can ask for it. */
  readonly reached: boolean;
}

/**
 * A goal's progress, for its bar. A balance below zero counts as nothing saved; one past the cost, as all of it.
 *
 * @param balance - The member's balance.
 * @param cost - The reward's cost, above zero.
 * @returns How far they are.
 */
export function goalProgress(balance: number, cost: number): GoalProgressValue {
  const saved = Math.min(Math.max(balance, 0), cost);
  return { saved, percent: Math.floor((saved * 100) / cost), reached: balance >= cost };
}
