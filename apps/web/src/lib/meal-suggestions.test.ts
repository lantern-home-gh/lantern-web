// meal-suggestions.test.ts: suggestions without AI: favourites not had in the household's weeks, longest ago first,
// never made first of all, and no more than the editor shows.

import { Temporal } from "@app/shared";
import { describe, expect, it } from "vitest";
import { notHadLately, SUGGESTIONS, type SuggestionSource } from "./meal-suggestions";

const TODAY = Temporal.PlainDate.from("2026-10-24");

/**
 * A recipe as the box holds it, with only what suggestions read.
 *
 * @param title - Its title.
 * @param favorite - Whether it's a favourite.
 * @param lastMadeOn - The last day it was had, or null for never.
 * @returns The recipe.
 */
function recipe(title: string, favorite: boolean, lastMadeOn: string | null): SuggestionSource {
  return {
    title,
    favorite,
    lastMadeOn: lastMadeOn === null ? null : Temporal.PlainDate.from(lastMadeOn),
  };
}

describe("notHadLately", () => {
  it("MEAL-7: suggests favourites not had in the weeks, never made first, then longest ago", () => {
    const box = [
      recipe("Tacos", true, "2026-10-20"),
      recipe("Lasagne", true, "2026-09-01"),
      recipe("Curry", true, null),
      recipe("Stew", true, "2026-08-15"),
      recipe("Salad", false, null),
      recipe("Pie", true, "2026-10-03"),
    ];
    // Three weeks back is 3 October, so the pie had then counts as not had lately.
    expect(notHadLately(box, TODAY, 3, "en").map((suggested) => suggested.title)).toEqual([
      "Curry",
      "Stew",
      "Lasagne",
      "Pie",
    ]);
  });

  it("MEAL-7: offers no more than the editor shows", () => {
    const box = Array.from({ length: 9 }, (_, index) =>
      recipe(`Dish ${String(index)}`, true, null),
    );
    expect(notHadLately(box, TODAY, 3, "en")).toHaveLength(SUGGESTIONS);
  });
});
