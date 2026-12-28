// route.ts: GET and POST /api/v1/meal-slots: the week planner's slots, and adding one of the household's own.

import { createMealSlot, getDb, listMealSlots } from "@app/core";
import { newMealSlotSchema, type MealSlot, type NewMealSlot } from "@app/shared";
import { defineRoute, json } from "@/server/route";

export const dynamic = "force-dynamic";

/** Every slot, hidden ones too, in order. Every signed-in member and every display may (401 otherwise). */
export const GET = defineRoute({
  method: "GET",
  auth: "required",
  handler: ({ principal }): Promise<MealSlot[]> => listMealSlots(getDb(), principal),
});

/**
 * Adds a slot after the others and answers 201. For adults and admins, or a display with an adult's PIN (403
 * `forbidden` for a child and the contributor, `pin_required` on a display); 400 for a bad body.
 */
export const POST = defineRoute<NewMealSlot>({
  method: "POST",
  auth: "required",
  body: newMealSlotSchema,
  handler: async ({ principal, body }) => json(await createMealSlot(getDb(), principal, body), 201),
});
