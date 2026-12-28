// slot-writes.ts: the Meal slots page's writes: a slot added, or changed (renamed, recoloured, shown or hidden, or
// moved to another place). Online only, each with an Idempotency-Key.
"use client";

import { apiFetch, mealSlotSchema, type MealSlotUpdate, type MemberColor } from "@app/shared";
import { useApiMutation } from "@/lib/api-mutation";

/**
 * A slot of the household's own, after the others.
 *
 * Side effects: POST /meal-slots; the slots and the weeks refetch (the change stream refreshes the weeks on a slot
 * notice).
 *
 * @returns The mutation; its input is the name and colour.
 */
export function useCreateSlot() {
  return useApiMutation(
    (input: { name: string; color: MemberColor }, headers) =>
      apiFetch(mealSlotSchema, "/meal-slots", { method: "POST", body: input, headers }),
    ["meal_slot"],
  );
}

/**
 * A slot, changed: a null name goes back to its kind's, and `sortOrder` is the place wanted.
 *
 * Side effects: PATCH /meal-slots/:id; the slots refetch.
 *
 * @returns The mutation; its input is the slot and the change.
 */
export function useUpdateSlot() {
  return useApiMutation(
    (input: { id: string; patch: MealSlotUpdate }, headers) =>
      apiFetch(mealSlotSchema, `/meal-slots/${input.id}`, {
        method: "PATCH",
        body: input.patch,
        headers,
      }),
    ["meal_slot"],
  );
}
