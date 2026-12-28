// recipe-box-writes.ts: the writes Settings → Household makes to import a recipe box: listing a box's recipes, and
// starting an import. Online only.
"use client";

import {
  apiFetch,
  boxRecipesResponseSchema,
  recipeBoxImportResponseSchema,
  type RecipeBoxConnection,
  type RecipeBoxImportStart,
} from "@app/shared";
import { useApiMutation } from "@/lib/api-mutation";

/**
 * Lists a box's recipes (`POST /recipe-box/recipes`), which also tests its address and token.
 *
 * @returns The mutation; its input is the connection, its output the recipes.
 */
export function useListBoxRecipes() {
  return useApiMutation(
    (body: RecipeBoxConnection, headers) =>
      apiFetch(boxRecipesResponseSchema, "/recipe-box/recipes", { method: "POST", body, headers }),
    [],
  );
}

/**
 * Starts an import (`POST /recipe-box/imports`), which the worker runs; refreshes the imports.
 *
 * @returns The mutation; its input is the body.
 */
export function useStartBoxImport() {
  return useApiMutation(
    (body: RecipeBoxImportStart, headers) =>
      apiFetch(recipeBoxImportResponseSchema, "/recipe-box/imports", {
        method: "POST",
        body,
        headers,
      }),
    ["recipe_box_import"],
  );
}
