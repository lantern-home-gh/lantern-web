// plan.ts: the hosted plans: what a household's instance offers, read by the server and the screens alike.

// A self-hosted install has no plan and offers everything; a hosted household is `free` or `full`. Free leaves out the
// features below, which the server refuses with `not_in_plan` and the screens hide (docs/decisions/1691-hosting.md).

import * as z from "zod";

/** The plans: `self` for a self-hosted install, `free` and `full` for a hosted household. */
export const PLANS = ["self", "free", "full"] as const;

export type Plan = (typeof PLANS)[number];

export const planSchema = z.enum(PLANS);

/** What the free plan leaves out: AI, photos and Immich, and the budget. Displays beyond one are counted, not a feature. */
export const PLAN_FEATURES = ["ai", "photos", "budget"] as const;

export type PlanFeature = (typeof PLAN_FEATURES)[number];

/** The problem code for a request the household's plan leaves out (403). */
export const NOT_IN_PLAN = "not_in_plan";

/**
 * How many wall displays a plan keeps working: one on free, any number otherwise.
 *
 * @param plan - The household's plan.
 * @returns The limit, or null for none.
 */
export function displayLimit(plan: Plan): number | null {
  return plan === "free" ? 1 : null;
}

/**
 * Whether a plan offers a feature.
 *
 * @param plan - The household's plan.
 * @param feature - The feature.
 * @returns False only for the free plan's left-out features.
 */
export function planOffers(plan: Plan, feature: PlanFeature): boolean {
  return plan !== "free" || !PLAN_FEATURES.includes(feature);
}
