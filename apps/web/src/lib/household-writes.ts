// household-writes.ts: replacing the household's settings, from Settings or from the screen a setting is about; online
// only, as an admin's changes are.
"use client";

import { apiFetch, householdSchema, type Household, type HouseholdUpdateBody } from "@app/shared";
import { useApiMutation } from "@/lib/api-mutation";

/**
 * Replaces the household's settings (`PUT /settings`), refreshing the household.
 *
 * @returns The mutation; its input is the whole body.
 */
export function useUpdateHousehold() {
  return useApiMutation(
    (body: HouseholdUpdateBody, headers): Promise<Household> =>
      apiFetch(householdSchema, "/settings", { method: "PUT", body, headers }),
    ["household"],
  );
}
