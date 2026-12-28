// recipe-marks.ts: a recipe's rating and favourite as the screens show them the moment they're pressed, before the
// server has answered: the recipe and the box's summary with the change folded in.

// A rating is each member's own (MEAL-3, #1804): pressing your stars changes your row, the average, and the count. The
// recipe's own read carries every member's row, so its average is worked out again from them exactly as the server
// does; the box's summary has only the average, the count, and yours, so yours is moved in and out of it.

import { type MemberRating, type Recipe, type RecipeRating, type RecipeSummary } from "@app/shared";

/** The signed-in member's own stars (1 to 5, null to clear them), as one press sets them. */
export interface RatingMark {
  readonly memberId: string;
  readonly stars: number | null;
}

/** A rating or a favourite, as one press changes it; the favourite is the household's. */
export interface RecipeMark {
  readonly rating?: RatingMark;
  readonly favorite?: boolean;
}

/**
 * An average to one decimal, as the server rounds it (`summarizeRatings` in `@app/core`), held within one to five.
 *
 * @param total - The stars added up.
 * @param count - How many rated.
 * @returns The average, or null with nobody.
 */
function averageOf(total: number, count: number): number | null {
  if (count <= 0) return null;
  return Math.min(5, Math.max(1, Math.round((total / count) * 10) / 10));
}

/**
 * A recipe's rating worked out from its members' rows, as the server works it out from active members' ratings.
 *
 * @param ratings - Every active member's rating.
 * @param readerId - The reader's member id, for `mine`.
 * @returns The average to one decimal, how many rated, and the reader's own.
 */
export function ratingFrom(ratings: readonly MemberRating[], readerId: string): RecipeRating {
  const total = ratings.reduce((sum, rating) => sum + rating.stars, 0);
  return {
    average: averageOf(total, ratings.length),
    count: ratings.length,
    mine: ratings.find((rating) => rating.memberId === readerId)?.stars ?? null,
  };
}

/**
 * The members' rows with one member's stars changed: replaced where they had rated, added after the rest where they
 * hadn't, and taken out when cleared. The screen puts the rows in the members' order.
 *
 * @param ratings - The rows as the cache holds them.
 * @param mark - Whose stars, and the new stars or null.
 * @returns A new list.
 */
export function withRow(ratings: readonly MemberRating[], mark: RatingMark): MemberRating[] {
  const others = ratings.filter((rating) => rating.memberId !== mark.memberId);
  if (mark.stars === null) return others;
  const at = ratings.findIndex((rating) => rating.memberId === mark.memberId);
  const row = { memberId: mark.memberId, stars: mark.stars };
  if (at === -1) return [...others, row];
  return ratings.map((rating, index) => (index === at ? row : rating));
}

/**
 * A summary's rating with the reader's own stars changed, for the box, which holds no rows: their old stars taken out
 * of the average and the new ones put in. The average was rounded to one decimal, so this one may be a tenth off until
 * the server answers.
 *
 * @param rating - The rating as the cache holds it.
 * @param stars - The reader's new stars, or null to clear them.
 * @returns The rating as it will be.
 */
export function withMyStars(rating: RecipeRating, stars: number | null): RecipeRating {
  let total = (rating.average ?? 0) * rating.count;
  let { count } = rating;
  if (rating.mine !== null) {
    total -= rating.mine;
    count -= 1;
  }
  if (stars !== null) {
    total += stars;
    count += 1;
  }
  return { average: averageOf(total, count), count: Math.max(0, count), mine: stars };
}

/**
 * An average as the stars draw it: to the nearest half star.
 *
 * @param average - The household's average, or null.
 * @returns The stars to fill, in halves, or null.
 */
export function halfStars(average: number | null): number | null {
  return average === null ? null : Math.round(average * 2) / 2;
}

/** What `markedRecipe` changes: a rating and a favourite, and a recipe's rows where it has them. */
type Markable = Pick<Recipe, "ratingSummary" | "favorite"> & {
  readonly ratings?: readonly MemberRating[];
};

/**
 * A recipe, or the box's summary of one, with a mark applied: only the fields the mark names change. A rating changes
 * the recipe's rows too, and its average comes from them.
 *
 * @param recipe - The recipe as the cache holds it.
 * @param mark - The rating or favourite pressed.
 * @returns A new object with the change; the same one for a mark that names nothing.
 */
export function markedRecipe<Item extends Markable>(recipe: Item, mark: RecipeMark): Item {
  if (mark.rating === undefined && mark.favorite === undefined) return recipe;
  const favorite = mark.favorite === undefined ? {} : { favorite: mark.favorite };
  if (mark.rating === undefined) return { ...recipe, ...favorite };
  if (recipe.ratings === undefined) {
    return {
      ...recipe,
      ...favorite,
      ...rated(withMyStars(recipe.ratingSummary, mark.rating.stars)),
    };
  }
  const ratings = withRow(recipe.ratings, mark.rating);
  return { ...recipe, ...favorite, ratings, ...rated(ratingFrom(ratings, mark.rating.memberId)) };
}

/**
 * The box with one recipe's mark applied. Its order stays as it was, favourites first included, until the server's
 * answer replaces it, so a recipe doesn't jump away from the finger that just starred it.
 *
 * @param recipes - The box as the cache holds it.
 * @param id - The recipe marked.
 * @param mark - The rating or favourite pressed.
 * @param worked - The recipe's rating as its own cached rows work it out, when the recipe is cached: exact, where the
 *   summary alone can only move the reader's stars in and out of a rounded average.
 * @returns A new list with that recipe changed; the same list when it isn't in it.
 */
export function markedRecipes(
  recipes: readonly RecipeSummary[],
  id: string,
  mark: RecipeMark,
  worked?: RecipeRating,
): RecipeSummary[] {
  if (!recipes.some((recipe) => recipe.id === id)) return [...recipes];
  return recipes.map((recipe) => {
    if (recipe.id !== id) return recipe;
    const marked = markedRecipe(recipe, mark);
    return mark.rating === undefined || worked === undefined
      ? marked
      : { ...marked, ...rated(worked) };
  });
}

/**
 * A rating as a cached recipe holds it.
 *
 * @param summary - The rating.
 * @returns The recipe's summary field.
 */
function rated(summary: RecipeRating): Pick<Recipe, "ratingSummary"> {
  return { ratingSummary: summary };
}
