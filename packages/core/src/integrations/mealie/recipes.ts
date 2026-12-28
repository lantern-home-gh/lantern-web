// recipes.ts: a Mealie recipe box read through its REST API with an API token, for importing it: its recipes, each in
// Lantern's fields, and their photos.

// Calls go through `jsonCaller` (`net/service-call.ts`): the admin's own address, a timeout, a size cap, and no
// redirects (docs/integrations/mealie.md, "Recipes").

import * as z from "zod";
import { parseMinutes } from "../../recipes/extract/normalize";
import { serviceFetch } from "../../net/guarded-fetch";
import { bytesCaller, jsonCaller, readAnswer } from "../../net/service-call";
import {
  BOX_CODES,
  MAX_BOX_PHOTO_BYTES,
  lineOf,
  linkOf,
  minutesOf,
  ratingOf,
  servingsOf,
  tagsOf,
  textOf,
  type BoxRecipe,
  type BoxRecipeSummary,
  type RecipeBoxSource,
} from "../../recipe-box/source";
import type { MealieConnection } from "./client";

const SERVICE = "Mealie";

const named = z.object({ name: z.string() }).nullish();

const summariesSchema = z.object({
  items: z.array(z.object({ slug: z.string().min(1), name: z.string().nullish() })),
});

// Mealie answers in camelCase (its models' alias generator); every field but the name may be missing or null.
const recipeSchema = z.object({
  id: z.string(),
  slug: z.string(),
  name: z.string().nullish(),
  description: z.string().nullish(),
  image: z.unknown().optional(),
  recipeServings: z.number().nullish(),
  recipeYield: z.string().nullish(),
  prepTime: z.string().nullish(),
  performTime: z.string().nullish(),
  cookTime: z.string().nullish(),
  totalTime: z.string().nullish(),
  prepTimeSeconds: z.number().nullish(),
  performTimeSeconds: z.number().nullish(),
  totalTimeSeconds: z.number().nullish(),
  orgURL: z.string().nullish(),
  rating: z.number().nullish(),
  tags: z.array(z.object({ name: z.string() })).nullish(),
  recipeIngredient: z
    .array(
      z.object({
        title: z.string().nullish(),
        originalText: z.string().nullish(),
        display: z.string().nullish(),
        quantity: z.number().nullish(),
        unit: named,
        food: named,
        note: z.string().nullish(),
      }),
    )
    .nullish(),
  recipeInstructions: z
    .array(z.object({ title: z.string().nullish(), text: z.string().nullish() }))
    .nullish(),
  notes: z.array(z.object({ title: z.string().nullish(), text: z.string().nullish() })).nullish(),
});

/**
 * Minutes from Mealie's seconds where it has them (newer releases), or else its words for the time.
 *
 * @param seconds - The time in seconds.
 * @param text - The time as written, such as "1 hour 30 minutes" or "PT1H30M".
 * @returns The minutes, or null.
 */
function minutesFrom(seconds: number | null | undefined, text: string | null | undefined) {
  return seconds != null && seconds > 0 ? minutesOf(seconds / 60) : parseMinutes(text ?? "");
}

/**
 * A Mealie server's recipes as a recipe box.
 *
 * @param connection - The address and API token.
 * @param options - The fetch, for tests.
 * @param options.fetch - Defaults to `serviceFetch()`: guarded on a hosted instance.
 * @returns The source, whose recipe ids are Mealie's slugs.
 */
export function createMealieRecipeSource(
  connection: MealieConnection,
  options: { readonly fetch?: typeof fetch } = {},
): RecipeBoxSource {
  const base = `${connection.address
    .trim()
    .replace(/\/+$/, "")
    .replace(/\/api$/, "")}/api`;
  const headers = { Authorization: `Bearer ${connection.token}` };
  const doFetch = options.fetch ?? serviceFetch();
  const call = jsonCaller(base, headers, SERVICE, doFetch, BOX_CODES);
  const file = bytesCaller(base, headers, SERVICE, doFetch, BOX_CODES, MAX_BOX_PHOTO_BYTES);

  return {
    recipes: async (): Promise<BoxRecipeSummary[]> =>
      // `perPage=-1` answers every recipe on one page.
      readAnswer(
        summariesSchema,
        await call("/recipes?perPage=-1&orderBy=name&orderDirection=asc"),
        SERVICE,
        BOX_CODES,
      ).items.map((item) => ({ id: item.slug, title: item.name ?? item.slug })),

    recipe: async (slug): Promise<BoxRecipe> => {
      const recipe = readAnswer(
        recipeSchema,
        await call(`/recipes/${encodeURIComponent(slug)}`),
        SERVICE,
        BOX_CODES,
      );
      const lines: string[] = [];
      for (const ingredient of recipe.recipeIngredient ?? []) {
        // A title starts a section before its ingredient, as a line ending in a colon does in Lantern.
        if (ingredient.title != null && ingredient.title.trim() !== "") {
          lines.push(`${ingredient.title.trim().slice(0, 499)}:`);
        }
        const line = textOf(
          500,
          ingredient.originalText,
          lineOf({
            amount: ingredient.quantity,
            unit: ingredient.unit?.name,
            food: ingredient.food?.name,
            note: ingredient.note,
          }),
          ingredient.display,
        );
        if (line !== null) lines.push(line);
      }
      // A step's title is its section's, which the steps after it share until the next.
      let section: string | undefined;
      const steps = (recipe.recipeInstructions ?? []).flatMap((step) => {
        section = textOf(200, step.title) ?? section;
        const text = step.text?.trim().slice(0, 5000) ?? "";
        return text === "" ? [] : [section === undefined ? { text } : { text, section }];
      });
      const notes = [
        recipe.description?.trim() ?? "",
        ...(recipe.notes ?? []).map((note) =>
          [note.title?.trim(), note.text?.trim()].filter(Boolean).join(": "),
        ),
      ].filter(Boolean);
      return {
        id: recipe.slug,
        title: textOf(200, recipe.name) ?? recipe.slug,
        servings: servingsOf(recipe.recipeServings),
        yieldText: textOf(100, recipe.recipeYield),
        prepMinutes: minutesFrom(recipe.prepTimeSeconds, recipe.prepTime),
        cookMinutes: minutesFrom(recipe.performTimeSeconds, recipe.performTime ?? recipe.cookTime),
        totalMinutes: minutesFrom(recipe.totalTimeSeconds, recipe.totalTime),
        ingredientLines: lines.slice(0, 200),
        steps: steps.slice(0, 200),
        tags: tagsOf((recipe.tags ?? []).map((tag) => tag.name)),
        sourceUrl: linkOf(recipe.orgURL),
        rating: ratingOf(recipe.rating),
        notes: notes.length === 0 ? null : notes.join("\n\n").slice(0, 5000),
        // Mealie keeps a recipe's photo under its id as original.webp; `image` is set only when it has one.
        photoPath:
          recipe.image == null || recipe.image === ""
            ? null
            : `/media/recipes/${encodeURIComponent(recipe.id)}/images/original.webp`,
      };
    },

    photo: (path) => file(path),
  };
}
