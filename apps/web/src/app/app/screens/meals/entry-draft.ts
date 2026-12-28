// entry-draft.ts: the meal editor's form: a recipe or free text, a day and a slot, notes, and who it is for; what it
// lacks before it can save, and what it sends: a new meal and its leftovers, or only what changed on an existing one.

import {
  MEAL_FREE_TEXT_MAX,
  type MealEntry,
  type MealEntryUpdate,
  type NewMealEntry,
  type Temporal,
} from "@app/shared";

/** The editor's fields, as typed. */
export interface MealDraft {
  readonly kind: "recipe" | "text";
  readonly recipeId: string | null;
  readonly freeText: string;
  readonly date: Temporal.PlainDate;
  readonly slotId: string;
  readonly notes: string;
  readonly memberIds: readonly string[];
}

/** What stops a draft from saving: no recipe chosen, or no words. */
export type MealDraftError = "recipe" | "freeText";

/**
 * A new meal's draft.
 *
 * @param date - Its day.
 * @param slotId - Its slot.
 * @param kind - A recipe, when the box has any, or free text.
 * @returns The empty draft.
 */
export function newDraft(
  date: Temporal.PlainDate,
  slotId: string,
  kind: MealDraft["kind"],
): MealDraft {
  return { kind, recipeId: null, freeText: "", date, slotId, notes: "", memberIds: [] };
}

/**
 * An existing meal's draft.
 *
 * @param entry - The meal.
 * @returns Its fields; a meal whose recipe was deleted keeps pointing at it until another is chosen.
 */
export function draftOf(entry: MealEntry): MealDraft {
  return {
    kind: entry.recipe === null ? "text" : "recipe",
    recipeId: entry.recipe?.id ?? null,
    freeText: entry.freeText ?? "",
    date: entry.date,
    slotId: entry.slotId,
    notes: entry.notes ?? "",
    memberIds: entry.memberIds,
  };
}

/**
 * The title of a meal's deleted recipe while the draft still points at it, for the editor's note on why no recipe in
 * the box is chosen: a deleted recipe is no longer listed there.
 *
 * @param entry - The meal being changed, or null for a new one.
 * @param draft - The draft.
 * @returns The deleted recipe's title, or null when the draft is free text, a new meal, or another recipe.
 */
export function deletedRecipeTitle(entry: MealEntry | null, draft: MealDraft): string | null {
  const recipe = entry?.recipe;
  if (recipe?.deleted !== true || draft.kind !== "recipe" || draft.recipeId !== recipe.id) {
    return null;
  }
  return recipe.title;
}

/**
 * What the draft lacks before it can save.
 *
 * @param draft - The draft.
 * @returns The missing field, or null when it can save.
 */
export function checkDraft(draft: MealDraft): MealDraftError | null {
  if (draft.kind === "recipe") return draft.recipeId === null ? "recipe" : null;
  return draft.freeText.trim() === "" ? "freeText" : null;
}

/**
 * The notes as sent: trimmed, and null when empty, which clears them.
 *
 * @param notes - The notes as typed.
 * @returns What the API stores.
 */
function notesOf(notes: string): string | null {
  const trimmed = notes.trim();
  return trimmed === "" ? null : trimmed;
}

/**
 * The body of a new meal, from a draft {@link checkDraft} passed.
 *
 * @param draft - The draft.
 * @returns The meal, without its id (the write mints one).
 */
export function createOf(draft: MealDraft): Omit<NewMealEntry, "id"> {
  const notes = notesOf(draft.notes);
  return {
    date: draft.date,
    slotId: draft.slotId,
    ...(draft.kind === "recipe" && draft.recipeId !== null
      ? { recipeId: draft.recipeId }
      : { freeText: draft.freeText.trim() }),
    ...(notes === null ? {} : { notes }),
    memberIds: [...draft.memberIds],
  };
}

/**
 * What changed on an existing meal, from a draft {@link checkDraft} passed. Only those fields are sent, so a change
 * made here doesn't undo one someone else made to another field meanwhile (the last writer wins per field).
 *
 * @param entry - The meal as it was.
 * @param draft - The draft.
 * @returns The changed fields, or null when nothing changed.
 */
export function patchOf(entry: MealEntry, draft: MealDraft): MealEntryUpdate | null {
  const patch: MealEntryUpdate = {};
  if (!draft.date.equals(entry.date)) patch.date = draft.date;
  if (draft.slotId !== entry.slotId) patch.slotId = draft.slotId;
  // Switching between a recipe and free text sends the new one; the server clears the other.
  if (draft.kind === "recipe") {
    if (draft.recipeId !== null && draft.recipeId !== entry.recipe?.id) {
      patch.recipeId = draft.recipeId;
    }
  } else if (draft.freeText.trim() !== entry.freeText) {
    patch.freeText = draft.freeText.trim();
  }
  const notes = notesOf(draft.notes);
  if (notes !== entry.notes) patch.notes = notes;
  const before = new Set(entry.memberIds);
  if (draft.memberIds.length !== before.size || draft.memberIds.some((id) => !before.has(id))) {
    patch.memberIds = [...draft.memberIds];
  }
  return Object.keys(patch).length === 0 ? null : patch;
}

/** How many days after a new meal's day the editor offers for its leftovers (#1667). */
export const LEFTOVER_DAYS = 3;

/**
 * The words of a leftovers meal: the meal's name in the template's words ("Leftovers: Lasagne"), its name shortened
 * with an ellipsis when the whole would be longer than free text may be, so a long recipe title can't make the queued
 * write fail. The length is counted as Zod counts it, in UTF-16 units, and the name is cut between whole characters
 * (graphemes), so an emoji, even one made of several, isn't split.
 *
 * @param words - The template, given the meal's name.
 * @param meal - The meal's name: its recipe's title, or its own words.
 * @returns The words, at most {@link MEAL_FREE_TEXT_MAX} long.
 */
export function leftoversText(words: (meal: string) => string, meal: string): string {
  const whole = words(meal);
  if (whole.length <= MEAL_FREE_TEXT_MAX) return whole;
  const shortened = (characters: readonly string[]) => words(`${characters.join("").trimEnd()}…`);
  let characters = Array.from(
    new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(meal),
    (part) => part.segment,
  );
  while (characters.length > 0 && shortened(characters).length > MEAL_FREE_TEXT_MAX) {
    characters = characters.slice(0, -1);
  }
  return shortened(characters);
}

/**
 * The bodies of a new meal's leftovers: free text in its slot on each day chosen, for its people, without its notes.
 * Free text (MEAL-2's "Leftovers"), so they add nothing to a grocery list and don't count as times its recipe was made,
 * and they aren't linked to the meal, so a later change to it doesn't follow them.
 *
 * @param draft - The new meal's draft, one {@link checkDraft} passed.
 * @param offsets - The days after its day chosen for leftovers, 1 for the next day.
 * @param text - Their words, from {@link leftoversText}.
 * @returns A body for each day chosen, in day order.
 */
export function leftoverCreates(
  draft: MealDraft,
  offsets: ReadonlySet<number>,
  text: string,
): Omit<NewMealEntry, "id">[] {
  return [...offsets]
    .sort((a, b) => a - b)
    .map((offset) => ({
      date: draft.date.add({ days: offset }),
      slotId: draft.slotId,
      freeText: text,
      memberIds: [...draft.memberIds],
    }));
}
