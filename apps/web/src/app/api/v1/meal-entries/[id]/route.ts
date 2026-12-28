// route.ts: PATCH and DELETE /api/v1/meal-entries/:id: changing or moving a meal, and removing it.

import { deleteMealEntry, getDb, updateMealEntry } from "@app/core";
import {
  mealEntryParamsSchema,
  mealEntryUpdateSchema,
  type MealEntry,
  type MealEntryUpdate,
} from "@app/shared";
import { defineRoute } from "@/server/route";

export const dynamic = "force-dynamic";

interface Params {
  id: string;
}

/**
 * Changes the fields sent; a move is `{ date, slotId }`. For adults and admins, or a display with an adult's PIN; 404
 * for an unknown or deleted entry; 400 for both a recipe and free text; 422 `unknown_slot` (a hidden slot included),
 * `unknown_recipe`, or `unknown_member`.
 */
export const PATCH = defineRoute<MealEntryUpdate, undefined, Params>({
  method: "PATCH",
  auth: "required",
  params: mealEntryParamsSchema,
  body: mealEntryUpdateSchema,
  handler: ({ principal, params, body }): Promise<MealEntry> =>
    updateMealEntry(getDb(), principal, params.id, body),
});

/** Removes an entry and answers 204, also when it was already removed; 404 for an unknown id. */
export const DELETE = defineRoute<undefined, undefined, Params>({
  method: "DELETE",
  auth: "required",
  params: mealEntryParamsSchema,
  handler: async ({ principal, params }) => {
    await deleteMealEntry(getDb(), principal, params.id);
    return new Response(null, { status: 204 });
  },
});
