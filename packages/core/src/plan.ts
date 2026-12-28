// plan.ts: the household's hosted plan, read from APP_PLAN, and the check every left-out route and job makes.

// Unset means a self-hosted install, which offers everything; `free` leaves out AI, photos and Immich, and the budget
// (`PLAN_FEATURES` in @app/shared). Nothing a plan leaves out is deleted: its rows stay, offered again with Full
// (docs/decisions/1691-hosting.md).

import { NOT_IN_PLAN, planOffers, type Plan, type PlanFeature } from "@app/shared";
import { ForbiddenError } from "./errors";

export type { PlanFeature };

/**
 * Reads `APP_PLAN`.
 *
 * @param value - The raw value; defaults to `process.env.APP_PLAN`, read on each call, so tests can set it.
 * @returns `self` when unset, else `free` or `full`.
 * @throws Error for any other value, so a typo can't silently pick a plan.
 */
export function getPlan(value: string | undefined = process.env.APP_PLAN): Plan {
  if (value === undefined || value === "") return "self";
  if (value === "free" || value === "full") return value;
  throw new Error(`APP_PLAN must be free or full (or unset); got "${value}".`);
}

/**
 * Whether this household's plan offers a feature.
 *
 * @param feature - The feature.
 * @param plan - The plan; defaults to {@link getPlan}'s.
 * @returns False only on the free plan, for what it leaves out.
 */
export function planAllows(feature: PlanFeature, plan: Plan = getPlan()): boolean {
  return planOffers(plan, feature);
}

/**
 * Refuses a request for something the household's plan leaves out.
 *
 * @param feature - The feature the request needs.
 * @param plan - The plan; defaults to {@link getPlan}'s.
 * @throws ForbiddenError `not_in_plan` (403) on the free plan for what it leaves out.
 */
export function assertPlanAllows(feature: PlanFeature, plan: Plan = getPlan()): void {
  if (!planAllows(feature, plan)) {
    throw new ForbiddenError(
      "This household's plan doesn't include this. It comes with Lantern Full.",
      NOT_IN_PLAN,
    );
  }
}

/**
 * Where a hosted household upgrades, for the screens' notices.
 *
 * @param value - The raw value; defaults to `process.env.APP_UPGRADE_URL`.
 * @returns The address, or null when unset or not an http(s) URL.
 */
export function upgradeUrl(value: string | undefined = process.env.APP_UPGRADE_URL): string | null {
  if (value === undefined || value === "") return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:" ? url.toString() : null;
  } catch {
    return null;
  }
}
