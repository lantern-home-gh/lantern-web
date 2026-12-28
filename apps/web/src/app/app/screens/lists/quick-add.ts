// quick-add.ts: what someone types into a list's quick-add row, read as an item: "2 l milk" is milk, 2 litres; a
// grocery item's note goes apart ("milk, semi-skimmed"); anything else without an amount stays as typed.

import { parseIngredientLine, type UnitCode } from "@app/shared";

/** An item as quick add reads it. */
export interface QuickAddItem {
  readonly text: string;
  readonly quantity: number | null;
  readonly unit: UnitCode | null;
  /** A grocery item's note ("large"), kept apart from its name; null elsewhere, where it stays in the text. */
  readonly note: string | null;
}

/** The longest item text the API takes. */
const MAX_TEXT = 200;
/** The largest quantity the API takes. */
const MAX_QUANTITY = 1_000_000;
/** The longest note the API takes. */
const MAX_NOTE = 2000;

/**
 * Reads a quick-add line with the recipe ingredient reader, so a list understands amounts as a recipe does.
 *
 * @param line - The line as typed.
 * @param notes - Whether the list keeps a note apart, as a grocery list does (LST-10).
 * @returns The item, or null for a blank line. A range ("2-3 apples") or an amount the API wouldn't take stays in the
 *   text as written, since an item holds one quantity.
 */
export function parseQuickAdd(line: string, notes = false): QuickAddItem | null {
  const typed = line.trim().slice(0, MAX_TEXT);
  if (typed === "") return null;
  const read = parseIngredientLine(typed);
  const range = read.qtyMax !== null || (read.qty !== null && read.qty > MAX_QUANTITY);
  // On a grocery list the note goes apart, "2 large eggs" and "milk, semi-skimmed" alike, so the item's name is its
  // product's (LST-10) and the note shows under it; elsewhere it stays beside the name in the text.
  if (notes && read.note !== null && read.name !== "" && !range) {
    return {
      text: read.name.slice(0, MAX_TEXT),
      quantity: read.qty,
      unit: read.qty === null ? null : read.unit,
      note: read.note.slice(0, MAX_NOTE),
    };
  }
  if (read.qty === null || range || read.name === "") {
    return { text: typed, quantity: null, unit: null, note: null };
  }
  const text = read.note === null ? read.name : `${read.name}, ${read.note}`;
  return { text: text.slice(0, MAX_TEXT), quantity: read.qty, unit: read.unit, note: null };
}
