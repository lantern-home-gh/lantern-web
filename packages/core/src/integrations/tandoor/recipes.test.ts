// recipes.test.ts: the Tandoor recipe box against the fake: its recipes a page at a time, one read into Lantern's
// fields (headers, steps' sections, times, keywords), its photo, and each failure's code.

import { describe, expect, it } from "vitest";
import { createTandoorRecipeSource } from "./recipes";
import { fakeTandoor } from "./test-support";

const CONNECTION = { address: "http://recipes.local/", token: "tda_token" };
const CURRY = {
  id: 7,
  name: "Chickpea curry",
  description: "Weeknight standby.",
  image: "http://web_recipes:8080/media/recipes/curry.jpg",
  keywords: [{ name: "Vegetarian" }, { name: "Quick" }],
  steps: [
    {
      name: "Sauce",
      instruction: "Fry the spices.",
      ingredients: [
        { is_header: true, note: "For the sauce", food: null, unit: null, amount: 0 },
        { original_text: "2 tsp cumin", amount: 2, unit: { name: "tsp" }, food: { name: "cumin" } },
        { amount: 1, unit: { name: "can" }, food: { name: "chickpeas" }, note: "drained" },
        { no_amount: true, amount: 0, food: { name: "salt" }, unit: null },
      ],
    },
    { name: "", instruction: "Simmer for 20 minutes.", ingredients: [] },
  ],
  working_time: 15,
  waiting_time: 20,
  servings: 4,
  servings_text: "",
  source_url: "",
  rating: 5,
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

describe("the Tandoor recipe box", () => {
  // Tandoor writes its next page with the host it was asked on behind its proxy: only the path is followed.
  it("MEAL-3: lists every recipe across pages of 100, following only each next page's path", async () => {
    const tandoor = fakeTandoor({
      recipes: Array.from({ length: 150 }, (_, index) => ({
        id: index + 1,
        name: `R${String(index + 1)}`,
      })),
    });
    const source = createTandoorRecipeSource(CONNECTION, { fetch: tandoor.fetch });
    const recipes = await source.recipes();
    expect(recipes).toHaveLength(150);
    expect(recipes[0]).toEqual({ id: "1", title: "R1" });
    expect(tandoor.state.requests.map((request) => request.path)).toEqual([
      "/api/recipe/?page_size=100",
      "/api/recipe/?page=2&page_size=100",
    ]);
  });

  // Under a SCRIPT_NAME, Tandoor writes its next pages and photos with the sub-path the admin's address already ends
  // with; asked for twice, page 2 was a 404 and every photo was lost (#1366).
  it("MEAL-3: under a sub-path, pages through every recipe and reads its photos without asking for it twice", async () => {
    const tandoor = fakeTandoor({
      prefix: "/recipes",
      recipes: [
        ...Array.from({ length: 249 }, (_, index) => ({
          id: index + 1,
          name: `R${String(index + 1)}`,
        })),
        { ...CURRY, id: 250, image: "http://web_recipes:8080/recipes/media/recipes/curry.jpg" },
      ],
      photos: { "/media/recipes/curry.jpg": new Uint8Array([9]) },
    });
    const source = createTandoorRecipeSource(
      { ...CONNECTION, address: "http://recipes.local/recipes/" },
      { fetch: tandoor.fetch },
    );
    expect(await source.recipes()).toHaveLength(250);
    const curry = await source.recipe("250");
    expect(curry.photoPath).toBe("/media/recipes/curry.jpg");
    expect([...(await source.photo(curry.photoPath ?? ""))]).toEqual([9]);
    expect(tandoor.state.requests.map((request) => request.path)).toEqual([
      "/recipes/api/recipe/?page_size=100",
      "/recipes/api/recipe/?page=2&page_size=100",
      "/recipes/api/recipe/?page=3&page_size=100",
      "/recipes/api/recipe/250/",
      "/recipes/media/recipes/curry.jpg",
    ]);
  });

  it("MEAL-3: reads a recipe into Lantern's fields, and its photo by its path on the admin's address", async () => {
    const tandoor = fakeTandoor({
      recipes: [CURRY],
      photos: { "/media/recipes/curry.jpg": new Uint8Array([9]) },
    });
    const source = createTandoorRecipeSource(CONNECTION, { fetch: tandoor.fetch });
    const recipe = await source.recipe("7");
    expect(recipe).toEqual({
      id: "7",
      title: "Chickpea curry",
      servings: 4,
      yieldText: null,
      prepMinutes: 15,
      cookMinutes: 20,
      totalMinutes: 35,
      ingredientLines: ["For the sauce:", "2 tsp cumin", "1 can chickpeas, drained", "salt"],
      steps: [{ text: "Fry the spices.", section: "Sauce" }, { text: "Simmer for 20 minutes." }],
      tags: ["Vegetarian", "Quick"],
      sourceUrl: null,
      rating: 5,
      notes: "Weeknight standby.",
      photoPath: "/media/recipes/curry.jpg",
    });
    expect([...(await source.photo(recipe.photoPath ?? ""))]).toEqual([9]);
    expect(tandoor.state.requests.at(-1)?.path).toBe("/media/recipes/curry.jpg");
  });

  it("MEAL-3: answers a refused token, a missing recipe, and a server error with recipe import's codes", async () => {
    const tandoor = fakeTandoor({ recipes: [CURRY] });
    const source = (token = "tda_token") =>
      createTandoorRecipeSource({ ...CONNECTION, token }, { fetch: tandoor.fetch });
    expect(await codeOf(source("wrong").recipes())).toBe("box_unauthorized");
    expect(await codeOf(source().recipe("99"))).toBe("box_not_found");
    tandoor.state.failWith = 503;
    expect(await codeOf(source().recipe("7"))).toBe("box_unreachable");
  });
});
