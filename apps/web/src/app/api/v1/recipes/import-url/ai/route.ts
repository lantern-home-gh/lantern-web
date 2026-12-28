// route.ts: POST /api/v1/recipes/import-url/ai: reads a social post's caption into a recipe with the AI provider, on
// request, when the caption rules found none. Synchronous, and slow with a model on the household's own server.

import { getDb, readRecipeWithAi } from "@app/core";
import { recipeImportRequestSchema, type RecipeImportRequest } from "@app/shared";
import { defineRoute, json } from "@/server/route";

export const dynamic = "force-dynamic";

/**
 * Reads the caption and saves the recipe (AI-6). Answers 201 `{ status: "imported", recipe, photo, servingsGuessed }`,
 * or 200 `{ status: "exists", recipe }` for a post the household has already imported (nothing sent).
 *
 * Errors: 401 without credentials; 403 for a child and the contributor, or `pin_required` on a display; 400 for a bad
 * body; 409 `ai_off` with the provider at None; 422 `import_disabled`, `too_many_readings` past 20 an hour or with two
 * already reading, `invalid_link`, the page fetch's codes, `no_caption`, or `no_recipe_in_text`; 502 with the
 * provider's code. Side effects: as readRecipeWithAi.
 */
export const POST = defineRoute<RecipeImportRequest>({
  method: "POST",
  plan: "ai",
  auth: "required",
  body: recipeImportRequestSchema,
  handler: async ({ principal, body }) => {
    const result = await readRecipeWithAi(getDb(), principal, body.url, {
      version: process.env.APP_VERSION ?? "dev",
    });
    return json(result, result.status === "imported" ? 201 : 200);
  },
});
