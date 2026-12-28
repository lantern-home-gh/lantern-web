// route.ts: POST /api/v1/recipes/:id/cooks: Made it, recording a day a recipe was made, with a note.

import { addRecipeCook, getDb } from "@app/core";
import { newRecipeCookSchema, recipeParamsSchema, type NewRecipeCook } from "@app/shared";
import { defineRoute, json } from "@/server/route";

export const dynamic = "force-dynamic";

interface Params {
  id: string;
}

/**
 * Records that the recipe was made, on the day sent or the household's today, and answers 201 with the entry. For
 * adults and admins, or a display with an adult's PIN (403, or `pin_required`); 404 for an unknown or deleted recipe;
 * 422 `future_date` for a day still to come; 400 for a bad body.
 */
export const POST = defineRoute<NewRecipeCook, undefined, Params>({
  method: "POST",
  auth: "required",
  params: recipeParamsSchema,
  body: newRecipeCookSchema,
  handler: async ({ principal, params, body }) =>
    json(await addRecipeCook(getDb(), principal, params.id, body), 201),
});
