// stores-view.ts: what the Stores page edits: a store's layout as its categories in walking order, moved up or down
// one at a time, whether a draft differs from the store as saved, and whether a store's name can be saved.

import type { Store, StoreAisle } from "@app/shared";

/**
 * A layout with one category moved, the others keeping their order; a move past either end leaves it where it is.
 *
 * @param layout - The categories in walking order.
 * @param index - The one to move.
 * @param by - How far: -1 is up (earlier), 1 is down.
 * @returns The layout afterwards.
 */
export function moveCategory(
  layout: readonly StoreAisle[],
  index: number,
  by: -1 | 1,
): StoreAisle[] {
  const to = index + by;
  const moving = layout[index];
  if (moving === undefined || to < 0 || to >= layout.length) return [...layout];
  const rest = layout.filter((_, at) => at !== index);
  return [...rest.slice(0, to), moving, ...rest.slice(to)];
}

/**
 * Whether two layouts read the same: the same categories in the same order, each with the same label (blank and
 * none alike, and spaces around a label ignored, as the server stores it).
 *
 * @param a - One layout.
 * @param b - The other.
 * @returns Whether they match.
 */
export function sameLayout(a: readonly StoreAisle[], b: readonly StoreAisle[]): boolean {
  const label = (entry: StoreAisle) => entry.aisleLabel?.trim() ?? "";
  return (
    a.length === b.length &&
    a.every(
      (entry, at) => entry.category === b[at]?.category && label(entry) === label(b[at] ?? entry),
    )
  );
}

/** Why a store name can't be saved: blank, or a live store already has it. */
export type StoreNameProblem = "required" | "taken";

/**
 * Checks a store name as typed, before it's sent: it can't be blank, and no other live store can have it, ignoring
 * case and the spaces around it, so "fresh market" isn't added beside "Fresh Market". The server takes either, so this
 * is the only check.
 *
 * @param name - The name as typed.
 * @param stores - The household's live stores.
 * @param self - The store being renamed, which may keep its own name in another case; none for a new store.
 * @returns The problem, or null for a name that can be saved.
 */
export function storeNameProblem(
  name: string,
  stores: readonly Pick<Store, "id" | "name">[],
  self?: string,
): StoreNameProblem | null {
  const typed = name.trim().toLocaleLowerCase();
  if (typed === "") return "required";
  const taken = stores.some(
    (store) => store.id !== self && store.name.trim().toLocaleLowerCase() === typed,
  );
  return taken ? "taken" : null;
}
