// suggest.ts: what the suggestion strip offers while someone types a new item.

// The list's checked items whose names match, so a thing bought before goes back on the list with one tap instead of
// being retyped, and on a grocery list the household's products that match, added with one tap too.

import {
  Temporal,
  itemName,
  normalizeName,
  productKey,
  type ListItem,
  type ListItemUpdate,
  type Product,
} from "@app/shared";

/** How many suggestions the strip shows of each kind. */
export const SUGGESTIONS = 5;

/**
 * How a name's key matches the query: 0 when it starts with it, 1 when a word in it does, 2 when it is inside a word.
 *
 * @param key - The name's key.
 * @param query - The typed text's key.
 * @returns The rank, or nothing for no match.
 */
function rankOf(key: string, query: string): number[] {
  const at = key.indexOf(query);
  return at === -1 ? [] : [at === 0 ? 0 : key[at - 1] === " " ? 1 : 2];
}

/**
 * The checked items that match what is typed, best first: a name that starts with it, then one with a word that
 * does, then any other that contains it; among equals, the most recently checked first. Names are compared by the
 * ingredient key (`normalizeName`), so case and plurals don't matter.
 *
 * @param items - The list's items.
 * @param typed - What is in the quick-add field.
 * @param limit - The most to return.
 * @returns The matching checked items; none for a blank field.
 */
export function suggest(
  items: readonly ListItem[],
  typed: string,
  limit = SUGGESTIONS,
): ListItem[] {
  const query = normalizeName(typed);
  if (query === "") return [];
  const matches = items.flatMap((item) => {
    if (!item.checked) return [];
    // The name the strip shows (its product's, after a rename) and the item's own, each without its note ("eggs,
    // large" is eggs), as the merge and the categories key them; the better match counts.
    const ranks = [productKey(itemName(item)), productKey(item.text)].flatMap((key) =>
      rankOf(key, query),
    );
    if (ranks.length === 0) return [];
    return [{ item, rank: Math.min(...ranks) }];
  });
  const checkedAt = (item: ListItem) => item.checkedAt ?? Temporal.Instant.fromEpochMilliseconds(0);
  return matches
    .sort(
      (a, b) => a.rank - b.rank || Temporal.Instant.compare(checkedAt(b.item), checkedAt(a.item)),
    )
    .slice(0, limit)
    .map((match) => match.item);
}

/**
 * The household's products that match what is typed, for a grocery list (LST-10): ranked as {@link suggest} ranks
 * items, by a product's name and every name that finds it, with an amount typed first set aside ("2 l mil" looks for
 * "mil"); among equals, by name. None already on the list, checked or not: a checked one is offered to put back.
 *
 * @param products - The household's products.
 * @param items - The list's items.
 * @param typed - What is in the quick-add field.
 * @param limit - The most to return.
 * @returns The matching products; none for a blank field.
 */
export function suggestProducts(
  products: readonly Product[],
  items: readonly ListItem[],
  typed: string,
  limit = SUGGESTIONS,
): Product[] {
  const query = productKey(typed);
  if (query === "") return [];
  const listed = new Set(items.flatMap((item) => (item.product == null ? [] : [item.product.id])));
  return products
    .flatMap((product) => {
      if (listed.has(product.id)) return [];
      const ranks = [productKey(product.name), ...product.keys].flatMap((key) =>
        rankOf(key, query),
      );
      return ranks.length === 0 ? [] : [{ product, rank: Math.min(...ranks) }];
    })
    .sort((a, b) => a.rank - b.rank || a.product.name.localeCompare(b.product.name))
    .slice(0, limit)
    .map((match) => match.product);
}

/**
 * The change that puts a checked item back on its list from the strip: an uncheck, and, when its product has a store,
 * that store (LST-9), as a new item for the product would be added; with none, the item keeps its own. A put-back is
 * not an add, so the server leaves the store alone unless it is sent (docs/decisions/657-product-store.md).
 *
 * @param item - The checked item.
 * @param products - The household's products, as cached.
 * @returns The item's patch.
 */
export function putBackPatch(item: ListItem, products: readonly Product[]): ListItemUpdate {
  const productId = item.product?.id;
  const storeId = products.find((product) => product.id === productId)?.storeId;
  return storeId == null ? { checked: false } : { checked: false, storeId };
}
