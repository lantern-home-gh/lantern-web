// focus.ts: where the keyboard's focus goes once the Meals week's editor has saved or deleted a meal, decided on plain
// data; the week's cards and empty cells carry the keys (`data-meal-focus`) the screen finds them by.

/** The attribute a meal's card or an empty cell's "+" holds its focus key in. */
export const MEAL_FOCUS_ATTRIBUTE = "data-meal-focus";

/**
 * The focus key of a meal's card.
 *
 * @param entryId - The meal.
 * @returns The key.
 */
export function entryFocusKey(entryId: string): string {
  return `entry:${entryId}`;
}

/**
 * The focus key of an empty cell's "+".
 *
 * @param cell - The cell, by `cellKey`.
 * @returns The key.
 */
export function addFocusKey(cell: string): string {
  return `add:${cell}`;
}

/** What the meal editor did before it closed. */
export type MealEdit =
  /** A meal added, or changed (moved to another day or slot, or not): its card, wherever it now is. */
  | { readonly kind: "saved"; readonly entryId: string }
  /** A meal deleted: a neighbour in its cell, or the cell's "+". */
  | {
      readonly kind: "deleted";
      readonly entryId: string;
      /** The cell it was in, by `cellKey`. */
      readonly cell: string;
      /** The meals in that cell as the editor opened, in order, the deleted one included. */
      readonly cellEntryIds: readonly string[];
    };

/**
 * Where the focus goes once the meal editor closes on a write, rather than back to the control that opened it, which
 * may have gone (WCAG 2.4.3): an empty cell's "+" is replaced by the meal added there, a card moved to another cell is
 * drawn there anew, and a deleted meal's card leaves.
 *
 * - **Saved:** the meal's card.
 * - **Deleted:** the next meal in its cell, else the one before, nearest first, so a run of deletes goes down the cell;
 *   else the cell's "+", which shows once the cell is empty (the table's alone: the phone's list of days has none).
 *
 * @param edit - What the editor did.
 * @param present - The focus keys of the cards and "+"s on screen now.
 * @returns The key to focus, or null when none is on screen, for the caller's fallback (the week's heading).
 */
export function mealEditFocus(edit: MealEdit, present: ReadonlySet<string>): string | null {
  if (edit.kind === "saved") {
    const key = entryFocusKey(edit.entryId);
    return present.has(key) ? key : null;
  }
  const at = edit.cellEntryIds.indexOf(edit.entryId);
  const neighbours =
    at < 0 ? [] : [...edit.cellEntryIds.slice(at + 1), ...edit.cellEntryIds.slice(0, at).reverse()];
  const wanted = [...neighbours.map(entryFocusKey), addFocusKey(edit.cell)];
  return wanted.find((key) => present.has(key)) ?? null;
}
