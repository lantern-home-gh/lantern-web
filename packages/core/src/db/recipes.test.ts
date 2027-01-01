// recipes.test.ts: the recipe mapper reads its JSON columns through their schemas: a row written by this code maps as
// it is.

// One that doesn't match falls back to its ingredients' text, parsed again, and no steps, rather than failing the whole
// recipe box. A linked photo becomes same-origin media addresses, and none while hidden or deleted. The history worked
// out when read rides along with the rating, and a Made it row maps to its plain date.

import { describe, expect, it } from "vitest";
import { Temporal } from "@app/shared";
import { NO_RATING } from "../meals/ratings";
import {
  NO_HISTORY,
  readIngredients,
  readSteps,
  toRecipeCook,
  toRecipePhoto,
  toRecipeSummary,
} from "./recipes";

const row = {
  id: "0190f3a0-0000-7000-8000-000000000001",
  title: "Soup",
  sourceUrl: "https://www.example.com/soup",
  servings: 4,
  yieldText: null,
  prepMinutes: null,
  cookMinutes: null,
  totalMinutes: 30,
  ingredients: [
    {
      text: "2 carrots",
      qty: 2,
      qtyMax: null,
      unit: null,
      name: "carrots",
      note: null,
      section: null,
    },
  ],
  steps: [{ text: "Simmer." }],
  tags: ["lunch"],
  favorite: false,
  notes: null,
  photoId: null,
  photo: null,
  createdByMemberId: null,
  deletedAt: null,
  createdAt: new Date("2032-01-01T00:00:00Z"),
  updatedAt: new Date("2032-01-01T00:00:00Z"),
};

describe("the recipe mapper", () => {
  it("MEAL-3: carries a history and maps a Made it row to its day", () => {
    const history = { lastMadeOn: Temporal.PlainDate.from("2032-01-05"), timesMade: 3 };
    expect(toRecipeSummary(row, history, NO_RATING)).toMatchObject({ timesMade: 3 });
    expect(toRecipeSummary(row, history, NO_RATING).lastMadeOn?.toString()).toBe("2032-01-05");
    const cook = toRecipeCook({
      id: "0190f3a0-0000-7000-8000-000000000002",
      recipeId: row.id,
      madeOn: new Date("2032-01-05T00:00:00Z"),
      note: "Kids loved it",
      memberId: null,
      createdAt: new Date("2032-01-05T19:30:00Z"),
    });
    expect(cook.date.toString()).toBe("2032-01-05");
    expect(cook).toMatchObject({ note: "Kids loved it", memberId: null });
  });

  it("maps a well-formed row as it is, with the host and the ingredients' names", () => {
    const rating = { average: 4.5, count: 2, mine: 5 };
    expect(toRecipeSummary(row, NO_HISTORY, rating)).toMatchObject({
      sourceHost: "example.com",
      ingredientNames: ["carrots"],
      ratingSummary: rating,
      lastMadeOn: null,
      timesMade: 0,
    });
    expect(readSteps(row)).toEqual([{ text: "Simmer." }]);
  });

  it("falls back to the ingredients' text, parsed again, when they don't match their schema", () => {
    const broken = {
      ...row,
      ingredients: [{ text: "300 ml stock", qty: "lots" }, "1 onion", { nothing: true }, 7],
    };
    expect(
      readIngredients(broken).map((ingredient) => [
        ingredient.qty,
        ingredient.unit,
        ingredient.name,
      ]),
    ).toEqual([
      [300, "ml", "stock"],
      [1, null, "onion"],
    ]);
    expect(readIngredients({ ...row, ingredients: { not: "a list" } })).toEqual([]);
  });

  // Lines saved before #1098 kept a container's size in their note, which showed as "1 can" and "crushed tomatoes, 28
  // ounce". Read back, they give the amount, keeping their product and the rest of their note.
  it("MEAL-3: reads a line saved as a container with its size in the note as its amount (#1098)", () => {
    const productId = "0199a7d2-0000-7000-8000-000000000001";
    const saved = {
      ...row,
      ingredients: [
        {
          text: "1 can diced tomatoes, 14 ounce, with juices",
          qty: 1,
          qtyMax: null,
          unit: "can",
          name: "diced tomatoes",
          note: "14 ounce, with juices",
          section: null,
          productId,
        },
        {
          text: "1 can black beans",
          qty: 1,
          qtyMax: null,
          unit: "can",
          name: "black beans",
          note: null,
          section: null,
          productId: null,
        },
      ],
    };
    expect(readIngredients(saved)).toEqual([
      expect.objectContaining({ qty: 14, unit: "oz", note: "with juices", productId }),
      expect.objectContaining({ qty: 1, unit: "can", note: null }),
    ]);
  });

  it("shows no steps when they don't match their schema", () => {
    expect(readSteps({ ...row, steps: [{ words: "Simmer." }] })).toEqual([]);
    expect(readSteps({ ...row, steps: "Simmer." })).toEqual([]);
  });
});

describe("toRecipePhoto", () => {
  const photo = {
    id: "0190f3a0-0000-7000-8000-0000000000aa",
    status: "ready" as const,
    error: null,
    bytes: null,
    sortedAt: new Date("2031-03-01T12:00:00Z"),
    displayKey: "0190f3a0-0000-7000-8000-0000000000aa.display.webp",
    thumbKey: "0190f3a0-0000-7000-8000-0000000000aa.thumb.webp",
    kind: "image" as const,
    durationMs: null,
    width: 1600,
    height: 1067,
    displaySize: null,
    takenAt: null,
    caption: null,
    source: "recipe" as const,
    sourceRef: null,
    sourceChecksum: null,
    sourceThumbhash: null,
    storage: "local" as const,
    linkId: null,
    moveAfter: null,
    uploaded: false,
    hidden: false,
    deletedAt: null,
    createdAt: new Date("2032-01-01T00:00:00Z"),
    updatedAt: new Date("2032-01-01T00:00:00Z"),
  };

  it("gives a photo's same-origin addresses and size, and none for no photo", () => {
    expect(toRecipePhoto(photo)).toEqual({
      id: photo.id,
      displayUrl: `/api/v1/media/${photo.displayKey}`,
      thumbUrl: `/api/v1/media/${photo.thumbKey}`,
      width: 1600,
      height: 1067,
    });
    expect(toRecipePhoto(null)).toBeNull();
  });

  it("gives none while the photo is hidden or deleted", () => {
    expect(toRecipePhoto({ ...photo, hidden: true })).toBeNull();
    expect(toRecipePhoto({ ...photo, deletedAt: new Date("2032-01-02T00:00:00Z") })).toBeNull();
  });
});
