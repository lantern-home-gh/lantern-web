// plan.ts: what the household's hosted plan offers, for the screens: free leaves out AI, photos and Immich,
// and the budget, which the screens then hide, and the server refuses anyway.
"use client";

import { planOffers, type PlanFeature } from "@app/shared";
import { useHousehold } from "./queries";

/**
 * Whether the household's plan offers a feature. Before `/household` loads, or from a household cached before plans,
 * it does, so nothing a plan offers ever flickers away.
 *
 * @param feature - The feature.
 * @returns False only on the free plan, for what it leaves out.
 */
export function usePlanOffers(feature: PlanFeature): boolean {
  const plan = useHousehold().data?.plan ?? "self";
  return planOffers(plan, feature);
}

/**
 * Whether the budget shows: the household turned it on (BUD-1) and its plan offers it.
 *
 * @returns True while both hold.
 */
export function useBudgetOn(): boolean {
  const on = useHousehold().data?.settings.budget === true;
  return usePlanOffers("budget") && on;
}
