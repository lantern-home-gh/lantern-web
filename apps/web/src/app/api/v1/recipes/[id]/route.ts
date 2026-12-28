// route.ts: GET, PATCH, and DELETE /api/v1/recipes/:id: one recipe, changing it, and deleting it.

import { deleteRecipe, getDb, getRecipe, updateRecipe } from "@app/core";
import {
  recipeParamsSchema,
  recipeUpdateSchema,
  type Recipe,
  type RecipeUpdate,
} from "@app/shared";
import { defineRoute } from "@/server/route";

export const dynamic = "force-dynamic";

interface Params {
  id: string;
}

/** One recipe, for every signed-in member and every display; 404 for an unknown or deleted one. */
export const GET = defineRoute<undefined, undefined, Params>({
  method: "GET",
  auth: "required",
  params: recipeParamsSchema,
  handler: ({ principal, params }): Promise<Recipe> => getRecipe(getDb(), principal, params.id),
});

/**
 * Changes the fields sent; a null `sourceUrl` clears the link. For adults and admins, or a display with an adult's
 * PIN (403, or `pin_required`); 404 for an unknown or deleted recipe; 400 for a bad body.
 */
export const PATCH = defineRoute<RecipeUpdate, undefined, Params>({
  method: "PATCH",
  auth: "required",
  params: recipeParamsSchema,
  body: recipeUpdateSchema,
  handler: ({ principal, params, body }): Promise<Recipe> =>
    updateRecipe(getDb(), principal, params.id, body),
});

/** Deletes a recipe and answers 204. For whoever may delete records (403 otherwise); 404 for an unknown one. */
export const DELETE = defineRoute<undefined, undefined, Params>({
  method: "DELETE",
  auth: "required",
  params: recipeParamsSchema,
  handler: async ({ principal, params }) => {
    await deleteRecipe(getDb(), principal, params.id);
    return new Response(null, { status: 204 });
  },
});
