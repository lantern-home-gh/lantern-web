// recipe-failure.ts: what a recipe's page or editor says when the recipe doesn't load: gone from the box, an address
// that names no recipe, or worth another try.

import { ApiError } from "@app/shared";

/** Why a recipe didn't load, each a line under `app.recipes`. */
export type RecipeFailure = "gone" | "noRecipe" | "unavailable";

/**
 * Why a recipe's read failed. Only a 404 means the recipe has gone; a 400 is an address whose id isn't one (a link
 * cut short); a dropped connection or a server error is worth another try. Reading every failure as gone told people a
 * recipe had left the box when only the network had.
 *
 * @param error - What the read threw.
 * @returns `gone` for a 404, `noRecipe` for a 400, and `unavailable` otherwise.
 */
export function recipeFailure(error: unknown): RecipeFailure {
  if (!(error instanceof ApiError)) return "unavailable";
  if (error.status === 404) return "gone";
  return error.status === 400 ? "noRecipe" : "unavailable";
}
