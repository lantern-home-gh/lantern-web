// recipe-prefill.ts: what a page without recipe data had, handed to manual entry in the tab's sessionStorage, by the
// recipe import page and by the phone app's share page, which is why the key and its shape are part of the host contract.

// The contract (docs/decisions/2011-recipe-prefill.md): whoever has a `no_recipe` answer from POST
// /api/v1/recipes/import-url writes it, as JSON, under `RECIPE_PREFILL_KEY`, and opens `RECIPE_PREFILL_PATH`. The
// editor reads it once, turns it into its own draft through `draftFromPage`, and removes it. `recipe-prefill.test.ts`
// pins the key, the path, and the shape, so none changes without lantern-mobile hearing of it.
"use client";

import { recipeImportPageSchema, type RecipeImportPage } from "@app/shared";

/** The sessionStorage key manual entry starts from. Part of the host contract: never rename it. */
export const RECIPE_PREFILL_KEY = "lantern.recipe-prefill";

/** Manual entry, which reads {@link RECIPE_PREFILL_KEY} as it opens. Part of the host contract. */
export const RECIPE_PREFILL_PATH = "/app/meals/recipes/new/manual";

/**
 * Leaves a page's fields for manual entry. The `no_recipe` answer can be passed as it came, since its `status` is
 * dropped on reading.
 *
 * Side effects: writes sessionStorage; a browser that refuses storage just opens a blank editor.
 *
 * @param page - The `no_recipe` answer, or the same fields without its status.
 */
export function putRecipePrefill(page: RecipeImportPage): void {
  try {
    sessionStorage.setItem(RECIPE_PREFILL_KEY, JSON.stringify(page));
  } catch {
    // NOTE: storage can be off (a private window, a full quota); the editor then starts blank, which is still usable.
  }
}

/**
 * The fields left for manual entry, if any. They stay until {@link clearRecipePrefill}, so React's double render in
 * development reads them twice rather than losing them on the second read.
 *
 * @returns The page's fields, or null when there are none or they aren't the answer's shape (storage is the browser's,
 * and an older app or build may have written something else).
 */
export function peekRecipePrefill(): RecipeImportPage | null {
  try {
    const text = sessionStorage.getItem(RECIPE_PREFILL_KEY);
    if (text === null) return null;
    const parsed = recipeImportPageSchema.safeParse(JSON.parse(text));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/**
 * Forgets the fields, once the editor has them.
 *
 * Side effects: removes them from sessionStorage.
 */
export function clearRecipePrefill(): void {
  try {
    sessionStorage.removeItem(RECIPE_PREFILL_KEY);
  } catch {
    // Nothing to clear without storage.
  }
}
