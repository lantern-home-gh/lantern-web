// product-key.ts: the one key that says two names are the same thing to buy, for merging recipes into the grocery
// list, offering checked items again, and filing items under categories: the normalized name of the line, read.

import { parseIngredientLine } from "./ingredients";
import { normalizeName } from "./normalize";

/**
 * The key of a name as written, its amount, unit, and note set aside, so "2 large eggs", "eggs, large" (as quick add
 * stores it), and a recipe's "Eggs" are one thing ("egg"). A name already read by the parser keys the same way
 * through `normalizeName`, which this applies to the line's name.
 *
 * @param text - An item's text or an ingredient line, as written.
 * @returns The key; empty for a blank text.
 */
export function productKey(text: string): string {
  return normalizeName(parseIngredientLine(text).name);
}
