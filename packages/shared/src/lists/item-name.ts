// item-name.ts: the name a list item shows: its product's, so renaming a product renames it on every list, unless the
// item's own text says more than a name, which then shows as typed.

import type { ListItem } from "../api/lists";
import { parseIngredientLine } from "../recipes/ingredients";

/**
 * The name an item shows. Its product's, when its own text is just a name ("milk", "Eggs"); otherwise its text as
 * typed, so nothing the text holds is hidden: a range or an amount it couldn't store ("2-3 apples"), or a note kept in
 * it ("eggs, large", from before grocery items had notes, or "Sunscreen (SPF 50)" on a list retyped to grocery).
 *
 * @param item - The item, with its product when it has one.
 * @param item.text - Its own text.
 * @param item.product - Its product, if any.
 * @returns The product's name, or the item's text.
 */
export function itemName(item: Pick<ListItem, "text" | "product">): string {
  if (item.product == null) return item.text;
  const read = parseIngredientLine(item.text);
  return read.qty === null && read.note === null ? item.product.name : item.text;
}
