// state.ts: where usage and error reports go, and how the household's setting reads: offered, always on, on, answered,
// and so whether reports are sent now.

// TEL-1 (#1872, SPEC Section 6.21; docs/decisions/1869-usage-reports.md). APP_TELEMETRY_URL is empty by default, and
// empty sends nothing and hides the setting, so no release reports until an install sets it (#1877 makes Lantern
// Home's address the default, behind its gate). A self-hosted or Full household sends only once an admin has answered;
// the free plan always sends, and keeps the stored choice for a move back to Full.
import type { HouseholdReports, Plan, ReportsStep } from "@app/shared";
import { getPlan } from "../plan";

/** The household's stored setting, as `householdReports` reads it. */
export interface StoredReports {
  readonly reportsOn: boolean;
  readonly reportsAnsweredAt: Date | null;
}

/**
 * Where reports go: `APP_TELEMETRY_URL`, an http(s) address.
 *
 * @param value - The raw value; `process.env.APP_TELEMETRY_URL` by default.
 * @returns The address, or null while it's unset, empty, or not http(s), which sends nothing and hides the setting.
 */
export function reportsUrl(
  value: string | undefined = process.env.APP_TELEMETRY_URL,
): string | null {
  if (value === undefined || value.trim() === "") return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:" ? url.toString() : null;
  } catch {
    return null;
  }
}

/**
 * The setting as the screens read it.
 *
 * @param stored - The household's stored choice and when it was made.
 * @param plan - The instance's plan; `getPlan()` by default.
 * @param url - Where reports go; `reportsUrl()` by default.
 * @returns Whether it's offered, always on, on, and answered.
 */
export function householdReports(
  stored: StoredReports,
  plan: Plan = getPlan(),
  url: string | null = reportsUrl(),
): HouseholdReports {
  const alwaysOn = plan === "free";
  return {
    available: url !== null,
    alwaysOn,
    on: alwaysOn || stored.reportsOn,
    answered: alwaysOn || stored.reportsAnsweredAt !== null,
  };
}

/**
 * Whether the household sends reports now: somewhere to send them, and on the free plan, or answered and on.
 *
 * @param stored - The household's stored choice and when it was made.
 * @param plan - The instance's plan; `getPlan()` by default.
 * @param url - Where reports go; `reportsUrl()` by default.
 * @returns True to keep and send reports.
 */
export function reportsActive(
  stored: StoredReports,
  plan: Plan = getPlan(),
  url: string | null = reportsUrl(),
): boolean {
  const state = householdReports(stored, plan, url);
  return state.available && state.answered && state.on;
}

/**
 * How the setup wizard shows the setting.
 *
 * @param plan - The instance's plan; `getPlan()` by default.
 * @param url - Where reports go; `reportsUrl()` by default.
 * @returns `hidden` with nowhere to send, `always` on the free plan, else `ask`.
 */
export function reportsStep(
  plan: Plan = getPlan(),
  url: string | null = reportsUrl(),
): ReportsStep {
  if (url === null) return "hidden";
  return plan === "free" ? "always" : "ask";
}
