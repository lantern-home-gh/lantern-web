// filter.ts: the recipe box's search and filters: words matched in titles, tags, and ingredient names, ignoring accents
// and case; favourites only; one tag; recipes not made lately; the tags worth offering; and what the results say.

import { Temporal, type RecipeSummary } from "@app/shared";

/** How many days without being made put a recipe under Not made lately. */
export const LATELY_DAYS = 30;

/** What the box shows, from the page's address: `?q=`, `?tag=`, `?favorites=1`, and `?notMadeLately=1`. */
export interface RecipeFilter {
  readonly query: string;
  readonly tag: string | null;
  readonly favorites: boolean;
  /** Only recipes not made in the {@link LATELY_DAYS} days up to today, or never made. */
  readonly notMadeLately: boolean;
}

/**
 * Text as the search compares it: without accents (crème is creme) and in lower case.
 *
 * @param text - The text.
 * @returns The folded text.
 */
export function foldText(text: string): string {
  return text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();
}

/**
 * The recipes that pass the filter, in the box's order. Every word of the query must appear in the title, a tag, or
 * an ingredient's name, so "lemon chicken" finds a lemon roast chicken and a chicken with lemons.
 *
 * @param recipes - The box, favourites first as the API orders it.
 * @param filter - The query, tag, and switches.
 * @param today - The household's today, which "lately" counts back from.
 * @returns The matching recipes.
 */
export function filterRecipes(
  recipes: readonly RecipeSummary[],
  filter: RecipeFilter,
  today: Temporal.PlainDate,
): RecipeSummary[] {
  const words = foldText(filter.query)
    .split(/\s+/)
    .filter((word) => word !== "");
  // Made after this day is made lately: today and the 29 days before it.
  const lately = today.subtract({ days: LATELY_DAYS });
  return recipes.filter((recipe) => {
    if (filter.favorites && !recipe.favorite) return false;
    if (
      filter.notMadeLately &&
      recipe.lastMadeOn !== null &&
      Temporal.PlainDate.compare(recipe.lastMadeOn, lately) > 0
    ) {
      return false;
    }
    if (filter.tag !== null && !recipe.tags.includes(filter.tag)) return false;
    if (words.length === 0) return true;
    const haystack = [recipe.title, ...recipe.tags, ...recipe.ingredientNames].map(foldText);
    return words.every((word) => haystack.some((text) => text.includes(word)));
  });
}

/**
 * The tags worth a filter chip: the most used first, then alphabetically.
 *
 * @param recipes - The box.
 * @param limit - How many at most.
 * @returns The tags.
 */
export function topTags(recipes: readonly RecipeSummary[], limit: number): string[] {
  const counts = new Map<string, number>();
  for (const recipe of recipes) {
    for (const tag of recipe.tags) counts.set(tag, (counts.get(tag) ?? 0) + 1);
  }
  return [...counts]
    .sort(([a, x], [b, y]) => y - x || a.localeCompare(b))
    .slice(0, limit)
    .map(([tag]) => tag);
}

/** What the box's live region says: nothing, that no recipe matches, or how many recipes show. */
export type ResultsStatus =
  | { readonly kind: "none" }
  | { readonly kind: "noMatch" }
  | { readonly kind: "count"; readonly count: number };

/**
 * What the box's one live region says, so a search or chip that changes the grid is announced (WCAG 4.1.3): the
 * no-match line, or the count. An empty box, or one not loaded yet, has a line of its own and says nothing here.
 *
 * @param boxSize - How many recipes the box holds.
 * @param shown - How many pass the filter.
 * @returns The status.
 */
export function resultsStatus(boxSize: number, shown: number): ResultsStatus {
  if (boxSize === 0) return { kind: "none" };
  if (shown === 0) return { kind: "noMatch" };
  return { kind: "count", count: shown };
}
