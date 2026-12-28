// filter.test.ts: the recipe box's search and filters: words across titles, tags, and ingredient names, ignoring
// accents and case; favourites and a tag; recipes not made lately, or never; which tags become chips; the results line.

import { Temporal, type RecipeSummary } from "@app/shared";
import { describe, expect, it } from "vitest";
import { filterRecipes, foldText, resultsStatus, topTags } from "./filter";

/**
 * A summary with only what the filter reads filled in.
 *
 * @param title - The title.
 * @param fields - The rest.
 * @returns The summary.
 */
function recipe(title: string, fields: Partial<RecipeSummary> = {}): RecipeSummary {
  return {
    id: `0195a1b2-0000-7000-8000-${String(title.length).padStart(12, "0")}`,
    title,
    sourceHost: null,
    servings: 4,
    totalMinutes: null,
    tags: [],
    favorite: false,
    ratingSummary: { average: null, count: 0, mine: null },
    lastMadeOn: null,
    timesMade: 0,
    photo: null,
    ingredientNames: [],
    ...fields,
  };
}

const chicken = recipe("Lemon roast chicken", {
  tags: ["dinner", "sunday"],
  favorite: true,
  ingredientNames: ["whole chicken", "lemon", "garlic"],
});
const brulee = recipe("Crème brûlée", {
  tags: ["dessert"],
  ingredientNames: ["double cream", "eggs"],
});
const curry = recipe("Chickpea curry", {
  tags: ["dinner", "vegan"],
  ingredientNames: ["chickpeas", "lemon"],
});
const box = [chicken, brulee, curry];
const all = { query: "", tag: null, favorites: false, notMadeLately: false };
const TODAY = Temporal.PlainDate.from("2032-02-11");

describe("filterRecipes", () => {
  it("matches words in titles, tags, and ingredient names, ignoring accents and case", () => {
    expect(filterRecipes(box, { ...all, query: "CREME" }, TODAY)).toEqual([brulee]);
    expect(filterRecipes(box, { ...all, query: "vegan" }, TODAY)).toEqual([curry]);
    expect(filterRecipes(box, { ...all, query: "lemon" }, TODAY)).toEqual([chicken, curry]);
  });

  // Every word must match somewhere, so a second word narrows rather than widens.
  it("needs every word", () => {
    expect(filterRecipes(box, { ...all, query: "lemon chickpeas" }, TODAY)).toEqual([curry]);
    expect(filterRecipes(box, { ...all, query: "lemon dessert" }, TODAY)).toEqual([]);
  });

  it("keeps favourites only, or one tag, and passes everything with no filter", () => {
    expect(filterRecipes(box, { ...all, favorites: true }, TODAY)).toEqual([chicken]);
    expect(filterRecipes(box, { ...all, tag: "dinner" }, TODAY)).toEqual([chicken, curry]);
    expect(filterRecipes(box, all, TODAY)).toEqual(box);
  });

  // Made 30 days ago is outside the last 30 days (today and the 29 before it); made 29 days ago is inside.
  it("MEAL-3: keeps recipes not made in the last 30 days, or never made", () => {
    const madeOn = (title: string, days: number | null) =>
      recipe(title, {
        lastMadeOn: days === null ? null : TODAY.subtract({ days }),
        timesMade: days === null ? 0 : 1,
      });
    const recent = [madeOn("Yesterday", 1), madeOn("Twenty-nine days", 29)];
    const lately = [madeOn("Thirty days", 30), madeOn("Forty days", 40), madeOn("Never", null)];
    expect(
      filterRecipes([...recent, ...lately], { ...all, notMadeLately: true }, TODAY).map(
        (summary) => summary.title,
      ),
    ).toEqual(["Thirty days", "Forty days", "Never"]);
  });
});

describe("foldText", () => {
  it("drops accents and case", () => {
    expect(foldText("Crème Brûlée")).toBe("creme brulee");
  });
});

describe("topTags", () => {
  it("puts the most used first, then alphabetically, up to the limit", () => {
    expect(topTags(box, 3)).toEqual(["dinner", "dessert", "sunday"]);
  });
});

describe("resultsStatus", () => {
  // "No recipe matches." was a line mounted only once nothing matched, so screen readers never heard it (#1393).
  it("says no recipe matches when the filter leaves none of a full box", () => {
    expect(resultsStatus(5, 0)).toEqual({ kind: "noMatch" });
  });

  it("counts what shows otherwise", () => {
    expect(resultsStatus(5, 2)).toEqual({ kind: "count", count: 2 });
    expect(resultsStatus(5, 5)).toEqual({ kind: "count", count: 5 });
  });

  it("says nothing for an empty box, which has its own line", () => {
    expect(resultsStatus(0, 0)).toEqual({ kind: "none" });
  });
});
