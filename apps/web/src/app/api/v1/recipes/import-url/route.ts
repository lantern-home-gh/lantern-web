// route.ts: POST /api/v1/recipes/import-url: adds a recipe from a pasted link, while an admin has turned recipe import
// on. Synchronous: the page, its photo, and the recipe in one request (docs/decisions/243-recipe-import.md).

import { getDb, importRecipeFromUrl } from "@app/core";
import { recipeImportRequestSchema, type RecipeImportRequest } from "@app/shared";
import { defineRoute, json } from "@/server/route";

export const dynamic = "force-dynamic";

/**
 * Imports a recipe. Answers 201 `{ status: "imported", recipe, photo, servingsGuessed }`, or 200 `{ status: "exists",
 * recipe }` for a link the household has already imported (nothing fetched), or 200 `{ status: "no_recipe", title,
 * sourceUrl, ingredientLines, steps }` for a page without recipe data (nothing saved).
 *
 * Errors: 401 without credentials; 403 for a child and the contributor, or `pin_required` on a display; 400 for a bad
 * body; 422 `import_disabled` while import is off, `too_many_imports` past 20 an hour or with two already running,
 * `invalid_link`, `private_address`, `not_found`, `forbidden`, `rate_limited`, `timeout`, `unreachable`, `too_large`,
 * `not_html`, or `server_error`.
 */
export const POST = defineRoute<RecipeImportRequest>({
  method: "POST",
  auth: "required",
  body: recipeImportRequestSchema,
  handler: async ({ principal, body }) => {
    const result = await importRecipeFromUrl(getDb(), principal, body.url, {
      version: process.env.APP_VERSION ?? "dev",
    });
    return json(result, result.status === "imported" ? 201 : 200);
  },
});
