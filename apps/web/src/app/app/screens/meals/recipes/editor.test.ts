// editor.test.ts: the recipe editor's model.

// Ingredient and step sections round-trip through the text fields, blank lines are dropped, the checks catch what the
// API would refuse, a new recipe sends every field, and a change sends only what changed, a removed photo as `photoId:
// null` and an uploaded one as its id.

import { Temporal, parseIngredientLines, type Recipe } from "@app/shared";
import { describe, expect, it } from "vitest";
import {
  BLANK_DRAFT,
  draftFromPage,
  draftOf,
  ingredientLinesOf,
  newRecipeBody,
  parseSteps,
  patchBody,
  problemsOf,
} from "./editor";

const ID = "0195a1b2-0000-7000-8000-000000000001";

const recipe: Recipe = {
  id: ID,
  title: "Pancakes",
  sourceUrl: "https://recipes.example.com/pancakes",
  sourceHost: "recipes.example.com",
  servings: 4,
  yieldText: null,
  prepMinutes: 10,
  cookMinutes: 20,
  totalMinutes: 30,
  ingredients: parseIngredientLines([
    "200 g plain flour",
    "For the topping:",
    "2 tbsp maple syrup",
  ]),
  steps: [{ text: "Whisk." }, { text: "Drizzle.", section: "To serve" }],
  tags: ["breakfast"],
  favorite: false,
  ratingSummary: { average: null, count: 0, mine: null },
  ratings: [],
  lastMadeOn: null,
  timesMade: 0,
  cooks: [],
  notes: null,
  photo: {
    id: ID,
    displayUrl: "/api/v1/media/d",
    thumbUrl: "/api/v1/media/t",
    width: 10,
    height: 10,
  },
  createdByMemberId: null,
  createdAt: Temporal.Instant.from("2032-02-01T10:00:00Z"),
  updatedAt: Temporal.Instant.from("2032-02-01T10:00:00Z"),
};

describe("the recipe editor's fields", () => {
  it("MEAL-3: shows sections as headings, and reads them back as they were", () => {
    const draft = draftOf(recipe);
    expect(draft.ingredients).toBe("200 g plain flour\nFor the topping:\n2 tbsp maple syrup");
    expect(draft.steps).toBe("Whisk.\nTo serve:\nDrizzle.");
    expect(parseIngredientLines(ingredientLinesOf(draft.ingredients))).toEqual(recipe.ingredients);
    expect(parseSteps(draft.steps)).toEqual(recipe.steps);
  });

  it("drops blank lines, and keeps a heading for the lines after it", () => {
    expect(ingredientLinesOf("\n 2 eggs \n\n  \nFor the sauce:\n")).toEqual([
      "2 eggs",
      "For the sauce:",
    ]);
    expect(parseSteps("First:\n\nBoil.\n\n")).toEqual([{ text: "Boil.", section: "First" }]);
  });
});

describe("draftFromPage", () => {
  // A page without recipe data still gives the editor its title, the link, and what was under its headings.
  it("MEAL-3: starts a new recipe from what a page without recipe data had", () => {
    expect(
      draftFromPage({
        title: null,
        sourceUrl: "https://recipes.example.com/soup",
        ingredientLines: ["6 tomatoes", "1 onion"],
        steps: [{ text: "Roast." }, { text: "Blend.", section: "To finish" }],
      }),
    ).toEqual({
      ...BLANK_DRAFT,
      sourceUrl: "https://recipes.example.com/soup",
      ingredients: "6 tomatoes\n1 onion",
      steps: "Roast.\nTo finish:\nBlend.",
    });
  });
});

describe("problemsOf", () => {
  it("passes a recipe with a title, and needs one", () => {
    expect(problemsOf({ ...BLANK_DRAFT, title: "Soup" })).toEqual({});
    expect(problemsOf(BLANK_DRAFT)).toEqual({ title: "required" });
  });

  it("refuses what the API would: servings, times, links, and too many tags", () => {
    const soup = { ...BLANK_DRAFT, title: "Soup" };
    expect(problemsOf({ ...soup, servings: "0" })).toEqual({ servings: "invalid" });
    expect(problemsOf({ ...soup, servings: "" })).toEqual({ servings: "required" });
    expect(problemsOf({ ...soup, prepMinutes: "1.5" })).toEqual({ prepMinutes: "invalid" });
    expect(problemsOf({ ...soup, sourceUrl: "recipes.example.com" })).toEqual({
      sourceUrl: "invalid",
    });
    expect(problemsOf({ ...soup, sourceUrl: "ftp://recipes.example.com/x" })).toEqual({
      sourceUrl: "invalid",
    });
    expect(problemsOf({ ...soup, tags: "a, b, c, d, e, f, g, h, i" })).toEqual({ tags: "invalid" });
  });
});

describe("what the editor sends", () => {
  it("MEAL-3: sends a new recipe whole, trimmed, with tags as the box keeps them", () => {
    expect(
      newRecipeBody(
        {
          ...BLANK_DRAFT,
          title: " Soup ",
          tags: "Lunch, lunch, Quick",
          notes: " ",
          prepMinutes: "15",
        },
        ID,
      ),
    ).toEqual({
      id: ID,
      title: "Soup",
      sourceUrl: null,
      servings: 4,
      prepMinutes: 15,
      cookMinutes: null,
      totalMinutes: null,
      ingredientLines: [],
      steps: [],
      tags: ["lunch", "quick"],
      notes: null,
      favorite: false,
    });
  });

  // A save sends only what this person changed, so it can't undo someone else's change to another field.
  it("MEAL-3: sends a change as only what changed, and a removed photo as photoId null", () => {
    const draft = draftOf(recipe);
    expect(patchBody(recipe, draft, ID)).toEqual({});
    expect(
      patchBody(
        recipe,
        { ...draft, servings: "8", ingredients: draft.ingredients.replace("200 g", "250 g") },
        ID,
      ),
    ).toEqual({
      servings: 8,
      ingredientLines: ["250 g plain flour", "For the topping:", "2 tbsp maple syrup"],
    });
    expect(patchBody(recipe, draft, null)).toEqual({ photoId: null });
    expect(patchBody({ ...recipe, photo: null }, draft, null)).toEqual({});
  });

  it("MEAL-3: sends a cover photo uploaded in the editor as its photoId, new or in place of one", () => {
    const uploaded = "01900000-0000-7000-8000-0000000000ff";
    expect(patchBody(recipe, draftOf(recipe), uploaded)).toEqual({ photoId: uploaded });
    expect(patchBody({ ...recipe, photo: null }, draftOf(recipe), uploaded)).toEqual({
      photoId: uploaded,
    });
    expect(newRecipeBody({ ...BLANK_DRAFT, title: "Soup" }, ID, uploaded)).toMatchObject({
      photoId: uploaded,
    });
    expect(newRecipeBody({ ...BLANK_DRAFT, title: "Soup" }, ID)).not.toHaveProperty("photoId");
  });

  // #1344: the favourite and notes were changed on the recipe's page while its editor was open.
  it("MEAL-3: works a change out against the recipe as the editor opened it, not as it is now", () => {
    const now: Recipe = { ...recipe, favorite: true, notes: "Double the syrup." };
    const draft = { ...draftOf(recipe), title: "Fluffy pancakes" };
    expect(patchBody(recipe, draft, ID)).toEqual({ title: "Fluffy pancakes" });
    // Against the live recipe, what changed elsewhere would go back as it was.
    expect(patchBody(now, draft, ID)).toEqual({
      title: "Fluffy pancakes",
      favorite: false,
      notes: null,
    });
  });
});
