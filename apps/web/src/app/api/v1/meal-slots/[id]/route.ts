// route.ts: PATCH /api/v1/meal-slots/:id: a slot's name, colour, place, and whether it is shown.

import { getDb, updateMealSlot } from "@app/core";
import {
  mealSlotParamsSchema,
  mealSlotUpdateSchema,
  type MealSlot,
  type MealSlotUpdate,
} from "@app/shared";
import { defineRoute } from "@/server/route";

export const dynamic = "force-dynamic";

interface Params {
  id: string;
}

/**
 * Changes a slot. For adults and admins, or a display with an adult's PIN (403, or `pin_required` on a display); 404
 * for an unknown slot; 422 `last_visible_slot` for hiding the only one shown, `name_required` for clearing the name
 * of a slot the household added; 400 for a bad body.
 */
export const PATCH = defineRoute<MealSlotUpdate, undefined, Params>({
  method: "PATCH",
  auth: "required",
  params: mealSlotParamsSchema,
  body: mealSlotUpdateSchema,
  handler: ({ principal, params, body }): Promise<MealSlot> =>
    updateMealSlot(getDb(), principal, params.id, body),
});
