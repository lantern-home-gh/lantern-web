// group.ts: a list's items as the Lists screen lays them out: under their categories on a grocery list, in the order
// a shop is walked, or for one store in that store's order with its aisle labels; in one run on any other list.

import { AISLES, type Aisle, type ListItem, type ListType, type Store } from "@app/shared";
import type { ListItemView } from "@/lib/offline-lists";

/** A run of unchecked items under one heading. */
export interface ItemGroup {
  /** The aisle they are under; null on a list that isn't grouped, which shows no heading. */
  readonly aisle: Aisle | null;
  /** Where the aisle is in the store the list is shown for ("Aisle 12", LST-9), or null. */
  readonly label: string | null;
  readonly items: readonly ListItemView[];
}

/** A list's items, laid out. */
export interface ListLayout {
  readonly groups: readonly ItemGroup[];
  /** The checked items, in board order: the last checked first. */
  readonly checked: readonly ListItemView[];
}

/**
 * Whether an item shows on a list shown for a store (LST-9): it is for that store, or for any.
 *
 * @param item - The item.
 * @param storeId - The store.
 * @returns True for the store's own items and those for any store.
 */
export function isForStore(item: ListItem, storeId: string): boolean {
  return item.storeId == null || item.storeId === storeId;
}

/**
 * Lays out a list's items. Each group keeps the board's order, so an item someone moved stays where they put it within
 * its aisle; an item no keyword filed (no category) goes under Other.
 *
 * @param type - The list's type: only a grocery list is grouped by aisle (to-do lists show in To-dos, LST-8).
 * @param items - Its items in board order.
 * @param store - The store a grocery list is shown for, or null for none: the default order, and every item.
 * @returns The groups, with no empty ones, and the checked items.
 */
export function layoutList(
  type: ListType,
  items: readonly ListItemView[],
  store: Store | null = null,
): ListLayout {
  const shown =
    type === "grocery" && store !== null
      ? items.filter((item) => isForStore(item, store.id))
      : items;
  const unchecked = shown.filter((item) => !item.checked);
  const checked = shown.filter((item) => item.checked);
  if (type !== "grocery") {
    return {
      groups: unchecked.length === 0 ? [] : [{ aisle: null, label: null, items: unchecked }],
      checked,
    };
  }
  const byAisle = new Map<Aisle, ListItemView[]>();
  for (const item of unchecked) {
    const aisle = item.category ?? "other";
    const group = byAisle.get(aisle);
    if (group === undefined) byAisle.set(aisle, [item]);
    else group.push(item);
  }
  const layout = store?.layout ?? [];
  const order = [
    ...layout,
    // As the server reads a layout: a category it doesn't name follows, in the default order.
    ...AISLES.filter((aisle) => !layout.some((entry) => entry.category === aisle)).map((aisle) => ({
      category: aisle,
      aisleLabel: null,
    })),
  ];
  const groups = order.flatMap(({ category, aisleLabel }) => {
    const run = byAisle.get(category);
    return run === undefined ? [] : [{ aisle: category, label: aisleLabel, items: run }];
  });
  return { groups, checked };
}
