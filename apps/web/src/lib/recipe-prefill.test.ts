// recipe-prefill.test.ts: the hand-off to manual entry that the phone app's share page relies on: its key, its path,
// and the `no_recipe` answer's shape, written as lantern-mobile writes it.

import { recipeImportResultSchema } from "@app/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BLANK_DRAFT, draftFromPage } from "@/app/app/screens/meals/recipes/editor";
import { screenPath } from "./navigation";
import {
  clearRecipePrefill,
  peekRecipePrefill,
  putRecipePrefill,
  RECIPE_PREFILL_KEY,
  RECIPE_PREFILL_PATH,
} from "./recipe-prefill";

/** A `no_recipe` answer as the server sends it, the caption as its notes. */
const ANSWER = {
  status: "no_recipe",
  title: "Lemon pasta",
  sourceUrl: "https://www.instagram.com/p/abc123/",
  ingredientLines: ["200 g spaghetti", "1 lemon"],
  steps: [{ text: "Boil the pasta." }, { text: "Zest the lemon.", section: "Sauce" }],
  notes: "Lemon pasta tonight! Boil the spaghetti, zest a lemon over it…",
};

/**
 * A tab's sessionStorage, in memory.
 *
 * @returns An empty store.
 */
function memoryStorage(): Storage {
  const items = new Map<string, string>();
  return {
    get length() {
      return items.size;
    },
    clear: () => {
      items.clear();
    },
    getItem: (key) => items.get(key) ?? null,
    key: (index) => [...items.keys()][index] ?? null,
    removeItem: (key) => {
      items.delete(key);
    },
    setItem: (key, value) => {
      items.set(key, value);
    },
  };
}

beforeEach(() => {
  vi.stubGlobal("sessionStorage", memoryStorage());
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("the host contract", () => {
  // lantern-mobile writes these literally: changing either breaks the share page without a word.
  it("MEAL-3: keeps its key and path", () => {
    expect(RECIPE_PREFILL_KEY).toBe("lantern.recipe-prefill");
    expect(RECIPE_PREFILL_PATH).toBe("/app/meals/recipes/new/manual");
    expect(screenPath("app", "meals", "recipes", "new", "manual")).toBe(RECIPE_PREFILL_PATH);
  });

  // The app stores the answer exactly as the server sent it, status and all.
  it("MEAL-3: reads a no_recipe answer stored as it came", () => {
    expect(recipeImportResultSchema.parse(ANSWER).status).toBe("no_recipe");
    sessionStorage.setItem("lantern.recipe-prefill", JSON.stringify(ANSWER));
    const page = peekRecipePrefill();
    expect(page).not.toBeNull();
    expect(page === null ? null : draftFromPage(page)).toEqual({
      ...BLANK_DRAFT,
      title: "Lemon pasta",
      sourceUrl: "https://www.instagram.com/p/abc123/",
      ingredients: "200 g spaghetti\n1 lemon",
      steps: "Boil the pasta.\nSauce:\nZest the lemon.",
      notes: "Lemon pasta tonight! Boil the spaghetti, zest a lemon over it…",
    });
  });

  // An older server leaves notes out, and the page may have no title.
  it("MEAL-3: reads an answer without notes or a title", () => {
    const older = { ...ANSWER, title: null, notes: undefined };
    sessionStorage.setItem(RECIPE_PREFILL_KEY, JSON.stringify(older));
    const page = peekRecipePrefill();
    expect(page?.title).toBeNull();
    expect(page !== null && "notes" in page).toBe(false);
    expect(page?.ingredientLines).toEqual(["200 g spaghetti", "1 lemon"]);
  });

  it("opens a blank editor for anything else", () => {
    sessionStorage.setItem(RECIPE_PREFILL_KEY, "not json");
    expect(peekRecipePrefill()).toBeNull();
    sessionStorage.setItem(RECIPE_PREFILL_KEY, JSON.stringify({ title: "Only a title" }));
    expect(peekRecipePrefill()).toBeNull();
  });
});

describe("putRecipePrefill", () => {
  it("leaves the fields until the editor clears them", () => {
    putRecipePrefill(ANSWER);
    expect(peekRecipePrefill()?.title).toBe("Lemon pasta");
    expect(peekRecipePrefill()?.title).toBe("Lemon pasta");
    clearRecipePrefill();
    expect(peekRecipePrefill()).toBeNull();
  });
});
