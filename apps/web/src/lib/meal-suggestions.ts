// meal-suggestions.ts: meal suggestions without AI: the household's favourite recipes it hasn't had lately,
// worked out from the recipe box the browser already has.

import { Temporal } from "@app/shared";

/** What a suggestion reads of a recipe: the box's summaries and full recipes both have it. */
export interface SuggestionSource {
  readonly title: string;
  readonly favorite: boolean;
  readonly lastMadeOn: Temporal.PlainDate | null;
}

/** How many suggestions the meal editor offers at once. */
export const SUGGESTIONS = 5;

/**
 * The favourites not had in the last `weeks` weeks, longest ago first (never made first of all), then by title.
 *
 * A recipe's `lastMadeOn` is the last day it was planned (in a shown slot) or marked as made, up to today, worked out by
 * the server (MEAL-3), so a favourite planned for next week still counts as not had lately until that day.
 *
 * @param recipes - The recipe box.
 * @param today - Today on the household's clock.
 * @param weeks - The household's `mealSuggestionWeeks`.
 * @param locale - For ordering titles.
 * @returns Up to {@link SUGGESTIONS} recipes.
 */
export function notHadLately<Item extends SuggestionSource>(
  recipes: readonly Item[],
  today: Temporal.PlainDate,
  weeks: number,
  locale: string,
): Item[] {
  const since = today.subtract({ weeks });
  return recipes
    .filter(
      (recipe) =>
        recipe.favorite &&
        (recipe.lastMadeOn === null || Temporal.PlainDate.compare(recipe.lastMadeOn, since) <= 0),
    )
    .sort((a, b) => {
      if (a.lastMadeOn === null || b.lastMadeOn === null) {
        return (
          Number(b.lastMadeOn === null) - Number(a.lastMadeOn === null) ||
          a.title.localeCompare(b.title, locale)
        );
      }
      return (
        Temporal.PlainDate.compare(a.lastMadeOn, b.lastMadeOn) ||
        a.title.localeCompare(b.title, locale)
      );
    })
    .slice(0, SUGGESTIONS);
}
