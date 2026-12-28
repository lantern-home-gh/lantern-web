// route.ts: POST /api/v1/recipe-box/recipes: a Mealie or Tandoor box's recipes, which also tests its address and token.

import { listBoxRecipes } from "@app/core";
import {
  recipeBoxConnectionSchema,
  type BoxRecipeChoice,
  type RecipeBoxConnection,
} from "@app/shared";
import { defineRoute } from "@/server/route";

export const dynamic = "force-dynamic";

/**
 * The box's recipes. Admins only (403 otherwise); 422 with the service's code (`box_unauthorized`, `box_unreachable`,
 * ...) when reading it fails. Network calls: as listBoxRecipes.
 */
export const POST = defineRoute<RecipeBoxConnection>({
  method: "POST",
  auth: "required",
  body: recipeBoxConnectionSchema,
  handler: async ({ principal, body }): Promise<{ recipes: BoxRecipeChoice[] }> => ({
    recipes: await listBoxRecipes(principal, body),
  }),
});
