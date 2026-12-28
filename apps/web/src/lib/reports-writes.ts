// reports-writes.ts: an admin's answer to Send usage and error reports, from Settings or the one-time notice; online
// only, as a household setting is.
"use client";

import { apiFetch, householdSchema, type Household, type ReportsSetting } from "@app/shared";
import { useApiMutation } from "@/lib/api-mutation";

/**
 * Saves the answer (`PUT /settings/reports`), refreshing the household.
 *
 * @returns The mutation; its input is `{ on }`, its output the household as it now is.
 */
export function useSetReports() {
  return useApiMutation(
    (body: ReportsSetting, headers): Promise<Household> =>
      apiFetch(householdSchema, "/settings/reports", { method: "PUT", body, headers }),
    ["household"],
  );
}
