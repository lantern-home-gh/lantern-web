// import-correction.test.ts: what the recipe editor works out after an import's first save: a draft's text as compared,
// the usage event, and asking at most once a week for each person on a device.

import { Temporal } from "@app/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BLANK_DRAFT } from "./editor";
import { draftText, importCheckedEvent, mayAsk, noteAsked } from "./import-correction";

/**
 * A device's localStorage, in memory, as the unit tests run without a browser.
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

describe("draftText", () => {
  it("FB-5: reads a draft's title and lines without blanks, headings kept, as the server reads them back", () => {
    expect(
      draftText({
        ...BLANK_DRAFT,
        title: "  Lemon Caper Cod ",
        ingredients: "For the fish:\n2 cod fillets\n\n 1 tbsp butter ",
        steps: "Sear the cod.\n",
      }),
    ).toEqual({
      title: "Lemon Caper Cod",
      ingredientLines: ["For the fish:", "2 cod fillets", "1 tbsp butter"],
      steps: ["Sear the cod."],
    });
    expect(draftText(BLANK_DRAFT).title).toBeNull();
  });
});

describe("importCheckedEvent", () => {
  it("FB-5: names the site and outcome with the counts alone", () => {
    const counts = {
      titleChanged: false,
      ingredientsAdded: 0,
      ingredientsRemoved: 0,
      stepsAdded: 0,
      stepsRemoved: 0,
      movedToSteps: 0,
      movedToIngredients: 0,
    };
    expect(importCheckedEvent("https://vm.tiktok.com/ZM1/", "no_recipe", counts)).toEqual({
      name: "recipe.import_checked",
      fields: { site: "tiktok", outcome: "no_recipe", ...counts },
    });
  });
});

describe("asking once a week", () => {
  beforeEach(() => {
    vi.stubGlobal("localStorage", memoryStorage());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("FB-5: asks a person again only a week after they were last asked, each person apart", () => {
    const monday = Temporal.Instant.from("2032-03-01T09:00:00Z");
    expect(mayAsk("sam", monday)).toBe(true);
    noteAsked("sam", monday);
    expect(mayAsk("sam", monday.add({ hours: 24 * 6 }))).toBe(false);
    expect(mayAsk("alex", monday)).toBe(true);
    expect(mayAsk("sam", monday.add({ hours: 24 * 7 }))).toBe(true);
    // Storage holding something else asks as if never asked.
    localStorage.setItem("lantern.import-asked", "[1,2]");
    expect(mayAsk("sam", monday)).toBe(true);
  });
});
