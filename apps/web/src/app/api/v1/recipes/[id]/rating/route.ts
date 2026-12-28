// route.ts: PUT and DELETE /api/v1/recipes/:id/rating: the signed-in member's own rating of a recipe, set or cleared.

import { getDb, getRecipe, setOwnRating } from "@app/core";
import {
  recipeParamsSchema,
  recipeRatingBodySchema,
  type Recipe,
  type RecipeRatingBody,
} from "@app/shared";
import { defineRoute } from "@/server/route";

export const dynamic = "force-dynamic";

interface Params {
  id: string;
}

/**
 * Sets the signed-in member's own rating, 1 to 5 stars, and answers with the recipe, its average and every member's
 * rating included. Only a member rates, as their own: 403 for a display, with a PIN too, and for the contributor; 404
 * for an unknown or deleted recipe; 400 for a bad body.
 */
export const PUT = defineRoute<RecipeRatingBody, undefined, Params>({
  method: "PUT",
  auth: "required",
  params: recipeParamsSchema,
  body: recipeRatingBodySchema,
  handler: async ({ principal, params, body }): Promise<Recipe> => {
    await setOwnRating(getDb(), principal, params.id, body.stars);
    return getRecipe(getDb(), principal, params.id);
  },
});

/**
 * Clears the signed-in member's own rating and answers with the recipe; clearing one that isn't there changes nothing.
 * 403 for a display and the contributor; 404 for an unknown or deleted recipe.
 */
export const DELETE = defineRoute<undefined, undefined, Params>({
  method: "DELETE",
  auth: "required",
  params: recipeParamsSchema,
  handler: async ({ principal, params }): Promise<Recipe> => {
    await setOwnRating(getDb(), principal, params.id, null);
    return getRecipe(getDb(), principal, params.id);
  },
});
