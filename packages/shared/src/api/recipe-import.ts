// recipe-import.ts: why adding a recipe from a link failed, as codes the app turns into words; each one is a 422 from
// POST /recipes/import-url.

import * as z from "zod";
import { recipeSchema, recipeStepSchema, recipeSummarySchema } from "./recipes";

/** Every reason an import can fail, in the order a request meets them. */
export const RECIPE_IMPORT_ERROR_CODES = [
  "import_disabled",
  "too_many_imports",
  "invalid_link",
  "private_address",
  "not_found",
  "forbidden",
  "rate_limited",
  "timeout",
  "unreachable",
  "too_large",
  "not_html",
  "server_error",
  // Reading a caption with AI (AI-6): the link has no caption, the AI found no recipe in it, or the hour's readings
  // are used up.
  "no_caption",
  "no_recipe_in_text",
  "too_many_readings",
] as const;

export const recipeImportErrorCodeSchema = z.enum(RECIPE_IMPORT_ERROR_CODES);

export type RecipeImportErrorCode = z.infer<typeof recipeImportErrorCodeSchema>;

/** Body of POST /recipes/import-url: the link as pasted (checked by the server, so a bad one gets its own code). */
export const recipeImportRequestSchema = z.object({ url: z.string().trim().min(1).max(8192) });

export type RecipeImportRequest = z.infer<typeof recipeImportRequestSchema>;

/**
 * What a page without recipe data had: its title, the link, any lines and steps found under its headings, and a
 * video's caption as its notes. The `no_recipe` answer is this with its status, and it's also what the phone app hands
 * manual entry after a link shared to it (`RECIPE_PREFILL_KEY` in apps/web's `lib/recipe-prefill.ts`), so it changes
 * only as the host contract does.
 */
export const recipeImportPageSchema = z.object({
  title: z.string().nullable(),
  sourceUrl: z.string(),
  ingredientLines: z.array(z.string()),
  steps: z.array(recipeStepSchema),
  // Optional: older servers leave it out.
  notes: z.string().max(5000).optional(),
});

export type RecipeImportPage = z.infer<typeof recipeImportPageSchema>;

/**
 * What an import did:
 *
 * - `imported` (201): the recipe, whether its photo was stored, and whether servings were guessed (the page didn't say);
 * - `exists` (200): the household already has a recipe from this link, and nothing was fetched;
 * - `no_recipe` (200): the page has no recipe data; nothing was saved, and manual entry starts from its title, the link,
 *   and any lines and steps found under its headings, with a video's caption as its notes.
 */
export const recipeImportResultSchema = z.discriminatedUnion("status", [
  z.object({
    status: z.literal("imported"),
    recipe: recipeSchema,
    photo: z.enum(["stored", "none", "failed"]),
    servingsGuessed: z.boolean(),
  }),
  z.object({ status: z.literal("exists"), recipe: recipeSummarySchema }),
  recipeImportPageSchema.extend({ status: z.literal("no_recipe") }),
]);

export type RecipeImportResult = z.infer<typeof recipeImportResultSchema>;
