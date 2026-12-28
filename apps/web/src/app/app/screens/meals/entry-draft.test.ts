// entry-draft.test.ts: the meal editor's form: what stops it saving, the body of a new meal, and that a change to an
// existing meal sends only what changed, a switch between recipe and free text included.

import { Temporal, type MealEntry } from "@app/shared";
import { describe, expect, it } from "vitest";
import {
  checkDraft,
  createOf,
  deletedRecipeTitle,
  draftOf,
  leftoverCreates,
  leftoversText,
  newDraft,
  patchOf,
} from "./entry-draft";

const MONDAY = Temporal.PlainDate.from("2032-02-09");
const DINNER = "0195a1b2-0000-7000-8000-000000000001";
const LUNCH = "0195a1b2-0000-7000-8000-000000000002";
const CURRY = "0195a1b2-0000-7000-8000-000000000010";
const SOUP = "0195a1b2-0000-7000-8000-000000000011";
const KIT = "0195a1b2-0000-7000-8000-000000000020";
const JO = "0195a1b2-0000-7000-8000-000000000021";

const entry: MealEntry = {
  id: "0195a1b2-0000-7000-8000-000000000099",
  date: MONDAY,
  slotId: DINNER,
  recipe: { id: CURRY, title: "Chickpea curry", photo: null, deleted: false },
  freeText: null,
  notes: null,
  memberIds: [KIT, JO],
};

describe("checkDraft", () => {
  it("needs a recipe for a recipe meal and words for a free-text one", () => {
    expect(checkDraft(newDraft(MONDAY, DINNER, "recipe"))).toBe("recipe");
    expect(checkDraft({ ...newDraft(MONDAY, DINNER, "text"), freeText: "   " })).toBe("freeText");
    expect(checkDraft({ ...newDraft(MONDAY, DINNER, "text"), freeText: "Leftovers" })).toBeNull();
  });
});

describe("deletedRecipeTitle", () => {
  // The box no longer lists a deleted recipe, so the editor says why none is chosen (#1393).
  const deleted: MealEntry = {
    ...entry,
    recipe: { id: CURRY, title: "Chickpea curry", photo: null, deleted: true },
  };

  it("names a deleted recipe while the draft still points at it", () => {
    expect(deletedRecipeTitle(deleted, draftOf(deleted))).toBe("Chickpea curry");
  });

  it("says nothing once another recipe or free text is chosen, for a live recipe, or for a new meal", () => {
    expect(deletedRecipeTitle(deleted, { ...draftOf(deleted), recipeId: SOUP })).toBeNull();
    expect(deletedRecipeTitle(deleted, { ...draftOf(deleted), kind: "text" })).toBeNull();
    expect(deletedRecipeTitle(entry, draftOf(entry))).toBeNull();
    expect(deletedRecipeTitle(null, newDraft(MONDAY, DINNER, "recipe"))).toBeNull();
  });
});

describe("createOf", () => {
  it("sends the recipe or the trimmed words, and leaves empty notes out", () => {
    expect(
      createOf({ ...newDraft(MONDAY, DINNER, "recipe"), recipeId: CURRY, freeText: "x" }),
    ).toEqual({
      date: MONDAY,
      slotId: DINNER,
      recipeId: CURRY,
      memberIds: [],
    });
    expect(
      createOf({
        ...newDraft(MONDAY, DINNER, "text"),
        freeText: " Pizza night ",
        notes: " Order at 6 ",
        memberIds: [KIT],
      }),
    ).toEqual({
      date: MONDAY,
      slotId: DINNER,
      freeText: "Pizza night",
      notes: "Order at 6",
      memberIds: [KIT],
    });
  });
});

describe("patchOf", () => {
  it("is null when nothing changed, whatever the order of the members", () => {
    expect(patchOf(entry, { ...draftOf(entry), memberIds: [JO, KIT] })).toBeNull();
  });

  // A move is a date or slot change alone, so it can't undo an edit someone else made to the meal meanwhile.
  it("sends only the day and slot for a move", () => {
    const tuesday = MONDAY.add({ days: 1 });
    expect(patchOf(entry, { ...draftOf(entry), date: tuesday, slotId: LUNCH })).toEqual({
      date: tuesday,
      slotId: LUNCH,
    });
  });

  it("switches between a recipe and free text by sending the new one", () => {
    expect(patchOf(entry, { ...draftOf(entry), kind: "text", freeText: "Leftovers" })).toEqual({
      freeText: "Leftovers",
    });
    expect(patchOf(entry, { ...draftOf(entry), recipeId: SOUP })).toEqual({ recipeId: SOUP });
  });

  it("clears notes with null and sends a changed set of members", () => {
    const noted = { ...entry, notes: "Double it" };
    expect(patchOf(noted, { ...draftOf(noted), notes: "  ", memberIds: [KIT] })).toEqual({
      notes: null,
      memberIds: [KIT],
    });
  });
});

describe("MEAL-2: a new meal's leftovers on the days after it", () => {
  const words = (meal: string) => `Leftovers: ${meal}`;

  it("puts free text in its slot on each day chosen, in day order, for its people, without its notes", () => {
    const draft = {
      ...newDraft(MONDAY, DINNER, "recipe"),
      recipeId: CURRY,
      notes: "Double the rice",
      memberIds: [KIT, JO],
    };

    expect(leftoverCreates(draft, new Set([2, 1]), "Leftovers: Chickpea curry")).toEqual([
      {
        date: MONDAY.add({ days: 1 }),
        slotId: DINNER,
        freeText: "Leftovers: Chickpea curry",
        memberIds: [KIT, JO],
      },
      {
        date: MONDAY.add({ days: 2 }),
        slotId: DINNER,
        freeText: "Leftovers: Chickpea curry",
        memberIds: [KIT, JO],
      },
    ]);
  });

  it("adds none while no day is chosen", () => {
    expect(leftoverCreates(newDraft(MONDAY, DINNER, "text"), new Set(), "Leftovers: Soup")).toEqual(
      [],
    );
  });

  it("names the meal in the template's words", () => {
    expect(leftoversText(words, "Chickpea curry")).toBe("Leftovers: Chickpea curry");
  });

  // A recipe's title may be as long as free text, so the words with it could be longer than the server takes, and the
  // queued write would fail; the name is shortened instead, between characters, so an emoji isn't cut in half.
  it("shortens a long name with an ellipsis to fit free text", () => {
    const text = leftoversText(words, `${"🍲".repeat(10)}${"a".repeat(110)}`);

    expect(text.length).toBeLessThanOrEqual(120);
    expect(text).toMatch(/^Leftovers: 🍲+a+…$/u);
    expect(text.endsWith("a…")).toBe(true);
    expect(leftoversText(words, "🍲".repeat(80))).toMatch(/^Leftovers: (🍲)+…$/u);
  });
});
