// recipe-marks.test.ts: a rating or favourite folded into the cached recipe and box the moment it's pressed, before
// the server answers: the reader's row, the household's average and count, and the average drawn to the half star.

import { type MemberRating, type Recipe, type RecipeRating, type RecipeSummary } from "@app/shared";
import { describe, expect, it } from "vitest";
import {
  halfStars,
  markedRecipe,
  markedRecipes,
  ratingFrom,
  withMyStars,
  withRow,
} from "./recipe-marks";

const UNRATED: RecipeRating = { average: null, count: 0, mine: null };

/**
 * A summary as the box holds one.
 *
 * @param id - Its id.
 * @param fields - Its rating and favourite.
 * @param fields.rating - Its rating.
 * @param fields.favorite - Whether it's a favourite.
 * @returns The summary.
 */
function summary(
  id: string,
  { rating = UNRATED, favorite = false }: { rating?: RecipeRating; favorite?: boolean } = {},
): RecipeSummary {
  return {
    id,
    title: id,
    sourceHost: null,
    servings: 4,
    totalMinutes: null,
    tags: [],
    favorite,
    ratingSummary: rating,
    lastMadeOn: null,
    timesMade: 0,
    photo: null,
    ingredientNames: [],
  };
}

/**
 * The parts of a recipe's own read that a mark changes, with every member's row and the rating they work out to.
 *
 * @param ratings - Every member's row.
 * @param readerId - The reader.
 * @returns The rating, the rows, and a favourite.
 */
function detail(
  ratings: MemberRating[],
  readerId: string,
): Pick<Recipe, "ratingSummary" | "ratings" | "favorite"> {
  const summarized = ratingFrom(ratings, readerId);
  return { ratingSummary: summarized, ratings, favorite: false };
}

describe("ratingFrom", () => {
  // #1805: the recipe's own read has every member's row, so its average is worked out again exactly as the server does.
  it("MEAL-3: averages active members' stars to one decimal, counting them, with the reader's own", () => {
    const rows = [
      { memberId: "alex", stars: 5 },
      { memberId: "sam", stars: 4 },
      { memberId: "maya", stars: 4 },
    ];
    expect(ratingFrom(rows, "sam")).toEqual({ average: 4.3, count: 3, mine: 4 });
    expect(ratingFrom(rows, "leo")).toEqual({ average: 4.3, count: 3, mine: null });
    expect(ratingFrom([], "leo")).toEqual(UNRATED);
  });
});

describe("withRow", () => {
  it("adds the reader's row after the others, replaces it in its place, and takes it out on clearing", () => {
    const rows = [
      { memberId: "alex", stars: 5 },
      { memberId: "sam", stars: 2 },
    ];
    expect(withRow(rows, { memberId: "maya", stars: 3 })).toEqual([
      ...rows,
      { memberId: "maya", stars: 3 },
    ]);
    expect(withRow(rows, { memberId: "alex", stars: 1 })).toEqual([
      { memberId: "alex", stars: 1 },
      { memberId: "sam", stars: 2 },
    ]);
    expect(withRow(rows, { memberId: "sam", stars: null })).toEqual([
      { memberId: "alex", stars: 5 },
    ]);
    // Clearing a rating that isn't there leaves the rows as they were.
    expect(withRow(rows, { memberId: "leo", stars: null })).toEqual(rows);
  });
});

describe("withMyStars", () => {
  // The box holds no rows: pressing a star moves the reader's own stars in or out of the average.
  it("adds a first rating, the reader's own", () => {
    expect(withMyStars(UNRATED, 4)).toEqual({ average: 4, count: 1, mine: 4 });
  });

  it("joins the others' average, and changes the reader's stars without counting them twice", () => {
    const others = { average: 3, count: 2, mine: null };
    expect(withMyStars(others, 5)).toEqual({ average: 3.7, count: 3, mine: 5 });
    const mine = { average: 3.7, count: 3, mine: 5 };
    expect(withMyStars(mine, 2)).toEqual({ average: 2.7, count: 3, mine: 2 });
  });

  it("takes the reader's stars out on clearing, back to unrated when they were the only ones", () => {
    expect(withMyStars({ average: 4, count: 1, mine: 4 }, null)).toEqual(UNRATED);
    expect(withMyStars({ average: 4, count: 2, mine: 5 }, null)).toEqual({
      average: 3,
      count: 1,
      mine: null,
    });
  });
});

describe("markedRecipe", () => {
  it("MEAL-3: changes the reader's row, the average, and the count in a recipe's own read at once", () => {
    const recipe = detail(
      [
        { memberId: "alex", stars: 5 },
        { memberId: "sam", stars: 4 },
      ],
      "maya",
    );
    const rated = markedRecipe(recipe, { rating: { memberId: "maya", stars: 2 } });
    expect(rated.ratingSummary).toEqual({ average: 3.7, count: 3, mine: 2 });
    expect(rated.ratings).toContainEqual({ memberId: "maya", stars: 2 });
    const cleared = markedRecipe(rated, { rating: { memberId: "maya", stars: null } });
    expect(cleared.ratingSummary).toEqual({ average: 4.5, count: 2, mine: null });
    expect(cleared.ratings.map((row) => row.memberId)).toEqual(["alex", "sam"]);
  });

  it("moves the reader's stars in a box's summary, and changes only the field the press names", () => {
    const recipe = summary("tacos", { rating: { average: 3, count: 2, mine: 2 }, favorite: true });
    expect(markedRecipe(recipe, { rating: { memberId: "maya", stars: 4 } })).toEqual({
      ...recipe,
      ratingSummary: { average: 4, count: 2, mine: 4 },
    });
    expect(markedRecipe(recipe, { favorite: false })).toEqual({ ...recipe, favorite: false });
  });

  it("leaves the recipe as it was for a press that names nothing, and never changes the cached one", () => {
    const recipe = detail([{ memberId: "maya", stars: 3 }], "maya");
    expect(markedRecipe(recipe, {})).toBe(recipe);
    markedRecipe(recipe, { rating: { memberId: "maya", stars: 1 } });
    expect(recipe.ratingSummary.mine).toBe(3);
    expect(recipe.ratings).toEqual([{ memberId: "maya", stars: 3 }]);
  });
});

describe("markedRecipes", () => {
  it("marks the one recipe in the box and keeps the box's order until the server answers", () => {
    const box = [summary("a", { favorite: true }), summary("b"), summary("c")];
    const marked = markedRecipes(box, "c", { favorite: true });
    expect(marked.map((recipe) => recipe.id)).toEqual(["a", "b", "c"]);
    expect(marked[2]?.favorite).toBe(true);
    expect(marked[1]).toBe(box[1]);
    expect(box[2]?.favorite).toBe(false);
  });

  // The summary's average is rounded, so moving stars in and out of it can be a tenth off; the cached recipe's rows give
  // the exact one.
  it("takes the recipe's own worked-out rating for a rating, where it's given", () => {
    const box = [summary("a", { rating: { average: 4.3, count: 3, mine: null } })];
    const worked = { average: 4, count: 4, mine: 3 };
    const mark = { rating: { memberId: "maya", stars: 3 } };
    expect(markedRecipes(box, "a", mark, worked)[0]?.ratingSummary).toEqual(worked);
    expect(markedRecipes(box, "a", { favorite: true }, worked)[0]?.ratingSummary).toEqual(
      box[0]?.ratingSummary,
    );
  });

  it("changes nothing for a recipe the box doesn't hold", () => {
    const box = [summary("a"), summary("b")];
    expect(markedRecipes(box, "z", { rating: { memberId: "maya", stars: 4 } })).toEqual(box);
  });
});

describe("halfStars", () => {
  // #1805: the household's average is drawn to the nearest half star.
  it("MEAL-3: rounds an average to the nearest half star, and none without one", () => {
    expect(halfStars(4.3)).toBe(4.5);
    expect(halfStars(4.2)).toBe(4);
    expect(halfStars(4.7)).toBe(4.5);
    expect(halfStars(4.8)).toBe(5);
    expect(halfStars(1)).toBe(1);
    expect(halfStars(null)).toBeNull();
  });
});
