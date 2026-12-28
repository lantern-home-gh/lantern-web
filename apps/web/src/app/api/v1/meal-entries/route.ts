// route.ts: POST /api/v1/meal-entries: adds a meal to the planner, one entry at a time.

import { createMealEntry, getDb } from "@app/core";
import { newMealEntrySchema, type NewMealEntry } from "@app/shared";
import { defineRoute, json } from "@/server/route";

export const dynamic = "force-dynamic";

/**
 * Adds an entry: 201, or 200 for a replayed create (its id, still live). For adults and admins, or a display with an
 * adult's PIN (403, or `pin_required` on a display); 400 for both or neither of a recipe and free text; 409 `exists`
 * for an id of a deleted entry; 422 `unknown_slot` (missing or hidden), `unknown_recipe`, or `unknown_member`.
 */
export const POST = defineRoute<NewMealEntry>({
  method: "POST",
  auth: "required",
  body: newMealEntrySchema,
  handler: async ({ principal, body }) => {
    const { entry, created } = await createMealEntry(getDb(), principal, body);
    return json(entry, created ? 201 : 200);
  },
});
