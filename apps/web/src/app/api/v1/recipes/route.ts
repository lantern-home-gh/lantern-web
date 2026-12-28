// route.ts: GET and POST /api/v1/recipes: the recipe box, and adding a recipe by hand.

import { createRecipe, getDb, listRecipes } from "@app/core";
import { newRecipeSchema, type NewRecipe, type RecipeSummary } from "@app/shared";
import { defineRoute, json } from "@/server/route";

export const dynamic = "force-dynamic";

/** The live recipes, favourites first, then by title. Every signed-in member and every display (401 otherwise). */
export const GET = defineRoute({
  method: "GET",
  auth: "required",
  handler: ({ principal }): Promise<RecipeSummary[]> => listRecipes(getDb(), principal),
});

/**
 * Adds a recipe and answers 201; its ingredient lines are parsed by the server. For adults and admins, or a display
 * with an adult's PIN (403 `forbidden` for a child and the contributor, `pin_required` on a display); 409 `exists`
 * for an id already used; 400 for a bad body (such as more than 200 lines).
 */
export const POST = defineRoute<NewRecipe>({
  method: "POST",
  auth: "required",
  body: newRecipeSchema,
  handler: async ({ principal, body }) => json(await createRecipe(getDb(), principal, body), 201),
});
