// recipes.ts: a Tandoor recipe box read through its REST API with an API token, for importing it: its recipes, each in
// Lantern's fields, and their photos.

// Calls go through `jsonCaller` (`net/service-call.ts`): the admin's own address, a timeout, a size cap, and no
// redirects (docs/integrations/tandoor.md).

import * as z from "zod";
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

const SERVICE = "Tandoor";

/** At most this many pages of 100 recipes, so a server answering pages without end can't keep an import going. */
const MAX_PAGES = 100;

/** A Tandoor server and an API token with the read scope, from its Settings → API. */
export interface TandoorConnection {
  /** Such as `http://recipes.local`; Tandoor's API is under `/api`. */
  readonly address: string;
  readonly token: string;
}

// Tandoor's ids are integers.
const id = z.union([z.int(), z.string().regex(/^\d+$/)]).transform(String);

const pageSchema = z.object({
  results: z.array(z.object({ id, name: z.string() })),
  next: z.string().nullish(),
});

const named = z.object({ name: z.string() }).nullish();

const recipeSchema = z.object({
  id,
  name: z.string(),
  description: z.string().nullish(),
  image: z.string().nullish(),
  keywords: z.array(z.object({ name: z.string() })).nullish(),
  steps: z
    .array(
      z.object({
        name: z.string().nullish(),
        instruction: z.string().nullish(),
        ingredients: z
          .array(
            z.object({
              food: named,
              unit: named,
              amount: z.number().nullish(),
              note: z.string().nullish(),
              is_header: z.boolean().nullish(),
              no_amount: z.boolean().nullish(),
              original_text: z.string().nullish(),
            }),
          )
          .nullish(),
      }),
    )
    .nullish(),
  working_time: z.number().nullish(),
  waiting_time: z.number().nullish(),
  servings: z.number().nullish(),
  servings_text: z.string().nullish(),
  source_url: z.string().nullish(),
  rating: z.number().nullish(),
});

/**
 * A path on the server from an address Tandoor gives: a page's `next`, or a photo, which it writes with the host it
 * was asked on (behind a proxy, perhaps not the admin's), so only the path and query are kept, relative to the
 * admin's address. Under a sub-path (Tandoor's `SCRIPT_NAME`), Tandoor's paths start with it, and the admin's address
 * ends with it, so it's taken off rather than asked for twice; a proxy that strips it leaves paths without it, which
 * are kept whole.
 *
 * @param address - The address.
 * @param basePath - The admin's address's path, such as `/recipes`, or empty at the server's root.
 * @returns The path and query; null for one that doesn't read.
 */
function pathOf(address: string, basePath: string): string | null {
  try {
    const url = new URL(address, "http://tandoor.invalid");
    const path =
      basePath !== "" && url.pathname.startsWith(`${basePath}/`)
        ? url.pathname.slice(basePath.length)
        : url.pathname;
    return `${path}${url.search}`;
  } catch {
    return null;
  }
}

/**
 * The path of the admin's address, without a trailing slash.
 *
 * @param base - The address, without `/api`.
 * @returns Such as `/recipes`, or empty for one at the server's root or that doesn't read.
 */
function basePathOf(base: string): string {
  try {
    return new URL(base).pathname.replace(/\/+$/, "");
  } catch {
    return "";
  }
}

/**
 * A Tandoor server's recipes as a recipe box.
 *
 * @param connection - The address and API token.
 * @param options - The fetch, for tests.
 * @param options.fetch - Defaults to `serviceFetch()`: guarded on a hosted instance.
 * @returns The source, whose recipe ids are Tandoor's numbers.
 */
export function createTandoorRecipeSource(
  connection: TandoorConnection,
  options: { readonly fetch?: typeof fetch } = {},
): RecipeBoxSource {
  const base = connection.address
    .trim()
    .replace(/\/+$/, "")
    .replace(/\/api$/, "");
  // Tandoor's API tokens are OAuth2 access tokens (its REST framework's OAuth2Authentication).
  const headers = { Authorization: `Bearer ${connection.token}` };
  const basePath = basePathOf(base);
  const doFetch = options.fetch ?? serviceFetch();
  const call = jsonCaller(base, headers, SERVICE, doFetch, BOX_CODES);
  const file = bytesCaller(base, headers, SERVICE, doFetch, BOX_CODES, MAX_BOX_PHOTO_BYTES);

  return {
    recipes: async (): Promise<BoxRecipeSummary[]> => {
      const recipes: BoxRecipeSummary[] = [];
      let path: string | null = "/api/recipe/?page_size=100";
      for (let page = 0; page < MAX_PAGES && path !== null; page += 1) {
        // Typed by hand: inferred, it would depend on `path`, which depends on it.
        const answer: z.infer<typeof pageSchema> = readAnswer(
          pageSchema,
          await call(path),
          SERVICE,
          BOX_CODES,
        );
        recipes.push(...answer.results.map((recipe) => ({ id: recipe.id, title: recipe.name })));
        path = answer.next == null ? null : pathOf(answer.next, basePath);
      }
      return recipes;
    },

    recipe: async (recipeId): Promise<BoxRecipe> => {
      const recipe = readAnswer(
        recipeSchema,
        await call(`/api/recipe/${encodeURIComponent(recipeId)}/`),
        SERVICE,
        BOX_CODES,
      );
      // Each step keeps its own ingredients; the recipe's are every step's, in order.
      const lines = (recipe.steps ?? []).flatMap((step) =>
        (step.ingredients ?? []).flatMap((ingredient) => {
          if (ingredient.is_header === true) {
            const header = (ingredient.note ?? ingredient.food?.name ?? "").trim();
            return header === "" ? [] : [`${header.slice(0, 499)}:`];
          }
          const line = textOf(
            500,
            ingredient.original_text,
            lineOf({
              amount: ingredient.no_amount === true ? null : ingredient.amount,
              unit: ingredient.unit?.name,
              food: ingredient.food?.name,
              note: ingredient.note,
            }),
          );
          return line === null ? [] : [line];
        }),
      );
      const steps = (recipe.steps ?? []).flatMap((step) => {
        const text = step.instruction?.trim().slice(0, 5000) ?? "";
        const section = step.name?.trim().slice(0, 200) ?? "";
        return text === "" ? [] : [section === "" ? { text } : { text, section }];
      });
      const prep = minutesOf(recipe.working_time);
      const cook = minutesOf(recipe.waiting_time);
      return {
        id: recipe.id,
        title: textOf(200, recipe.name) ?? `Recipe ${recipe.id}`,
        servings: servingsOf(recipe.servings),
        yieldText: textOf(100, recipe.servings_text),
        prepMinutes: prep,
        cookMinutes: cook,
        // Tandoor keeps working and waiting time; together they are the whole.
        totalMinutes: prep === null && cook === null ? null : minutesOf((prep ?? 0) + (cook ?? 0)),
        ingredientLines: lines.slice(0, 200),
        steps: steps.slice(0, 200),
        tags: tagsOf((recipe.keywords ?? []).map((keyword) => keyword.name)),
        sourceUrl: linkOf(recipe.source_url),
        rating: ratingOf(recipe.rating),
        notes: textOf(5000, recipe.description),
        photoPath:
          recipe.image == null || recipe.image === "" ? null : pathOf(recipe.image, basePath),
      };
    },

    photo: (path) => file(path),
  };
}
