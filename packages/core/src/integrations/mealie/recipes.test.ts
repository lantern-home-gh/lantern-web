// recipes.test.ts: the Mealie recipe box against the fake: its recipes, one read into Lantern's fields (sections,
// times in seconds or words, tags, notes), its photo, and each failure's code.

import { describe, expect, it } from "vitest";
import { createMealieRecipeSource } from "./recipes";
import { fakeMealie } from "./test-support";

const CONNECTION = { address: "http://mealie.local:9000", token: "mealie-token" };
const SOUP = {
  id: "5b1e2c4a-0000-4000-8000-000000000001",
  slug: "tomato-soup",
  name: "Tomato soup",
  description: "Grandma's.",
  image: "abc123",
  recipeServings: 4,
  recipeYield: "4 bowls",
  prepTimeSeconds: 600,
  performTime: "1 hour",
  totalTime: "PT1H10M",
  orgURL: "https://example.com/soup",
  rating: 4.4,
  tags: [{ name: "Soup" }, { name: "soup" }, { name: "Winter" }],
  recipeIngredient: [
    { title: "For the soup", originalText: "1 kg tomatoes", quantity: 1 },
    { quantity: 2, unit: { name: "tbsp" }, food: { name: "olive oil" }, note: "extra virgin" },
    { display: "Salt to taste" },
  ],
  recipeInstructions: [
    { title: "Base", text: "Soften the onions." },
    { text: "Add the tomatoes." },
    { title: "", text: "  " },
  ],
  notes: [{ title: "Tip", text: "Freezes well." }],
};

/**
 * The code a failed call threw.
 *
 * @param call - The call.
 * @returns Its error's code.
 */
async function codeOf(call: Promise<unknown>): Promise<string | undefined> {
  const error = await call.then(
    () => undefined,
    (thrown: unknown) => thrown as { code?: string },
  );
  return error?.code;
}

describe("the Mealie recipe box", () => {
  it("MEAL-3: lists the recipes by slug, every one on one page", async () => {
    const mealie = fakeMealie({ recipes: [SOUP] });
    const source = createMealieRecipeSource(CONNECTION, { fetch: mealie.fetch });
    expect(await source.recipes()).toEqual([{ id: "tomato-soup", title: "Tomato soup" }]);
    expect(mealie.state.requests[0]?.path).toBe(
      "/api/recipes?perPage=-1&orderBy=name&orderDirection=asc",
    );
  });

  it("MEAL-3: reads a recipe into Lantern's fields, and its photo by the recipe's id", async () => {
    const photo = new Uint8Array([1, 2, 3]);
    const mealie = fakeMealie({ recipes: [SOUP], photos: { [SOUP.id]: photo } });
    const source = createMealieRecipeSource(CONNECTION, { fetch: mealie.fetch });
    const recipe = await source.recipe("tomato-soup");
    expect(recipe).toEqual({
      id: "tomato-soup",
      title: "Tomato soup",
      servings: 4,
      yieldText: "4 bowls",
      // Seconds where Mealie has them, its words otherwise.
      prepMinutes: 10,
      cookMinutes: 60,
      totalMinutes: 70,
      ingredientLines: [
        "For the soup:",
        "1 kg tomatoes",
        "2 tbsp olive oil, extra virgin",
        "Salt to taste",
      ],
      steps: [
        { text: "Soften the onions.", section: "Base" },
        { text: "Add the tomatoes.", section: "Base" },
      ],
      tags: ["Soup", "Winter"],
      sourceUrl: "https://example.com/soup",
      rating: 4,
      notes: "Grandma's.\n\nTip: Freezes well.",
      photoPath: `/media/recipes/${SOUP.id}/images/original.webp`,
    });
    expect([...(await source.photo(recipe.photoPath ?? ""))]).toEqual([1, 2, 3]);
  });

  it("MEAL-3: reads a bare recipe with nothing but its name", async () => {
    const mealie = fakeMealie({
      // No `image` at all, as Mealie leaves out a recipe that never had one (#943).
      recipes: [{ id: "x", slug: "toast", name: "Toast" }],
    });
    const source = createMealieRecipeSource(CONNECTION, { fetch: mealie.fetch });
    expect(await source.recipe("toast")).toMatchObject({
      title: "Toast",
      servings: null,
      prepMinutes: null,
      ingredientLines: [],
      steps: [],
      tags: [],
      sourceUrl: null,
      rating: null,
      notes: null,
      photoPath: null,
    });
  });

  it("MEAL-3: answers a refused token, a missing recipe, and a server error with recipe import's codes", async () => {
    const mealie = fakeMealie({ recipes: [SOUP] });
    const source = (token = "mealie-token") =>
      createMealieRecipeSource({ ...CONNECTION, token }, { fetch: mealie.fetch });
    expect(await codeOf(source("wrong").recipes())).toBe("box_unauthorized");
    expect(await codeOf(source().recipe("gone"))).toBe("box_not_found");
    mealie.state.failWith = 500;
    expect(await codeOf(source().recipes())).toBe("box_unreachable");
  });
});
