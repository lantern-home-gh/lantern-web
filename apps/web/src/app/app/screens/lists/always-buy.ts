// always-buy.ts: Always buy here in a grocery item's editor: which store it is about, whether that store is already
// its product's, and what a press changes.

/** Always buy here's state while it shows. */
export interface AlwaysBuyHere {
  /** The store it is about: the one chosen for the item, or the product's own while the item is for any store. */
  readonly storeId: string;
  /** Whether that store is already the product's. */
  readonly on: boolean;
}

/** What a press changes. */
export interface AlwaysBuyHerePress {
  /** The product's new store: the one the switch is about when turned on, none when turned off. */
  readonly productStoreId: string | null;
  /** Whether the item's store choice goes back to any store, as the server moves it with the product's others. */
  readonly freesItem: boolean;
}

/**
 * Always buy here's state. It shows only for an item with a product, and only while a store is chosen for the item or
 * the product has one. A store that isn't among the household's live stores counts as none, as after a store's delete
 * the cache hasn't caught up with.
 *
 * @param product - The item's product as the products read has it (a `storeId` missing from an old answer is none),
 *   or undefined for an item without one or before the read.
 * @param chosen - The store chosen for the item in the editor, or null for any store.
 * @param stores - The household's live stores.
 * @returns The state, or null where the switch doesn't show.
 */
export function alwaysBuyHere(
  product: { readonly storeId?: string | null } | undefined,
  chosen: string | null,
  stores: readonly { readonly id: string }[],
): AlwaysBuyHere | null {
  if (product === undefined) return null;
  const live = (id: string | null | undefined) =>
    id != null && stores.some((store) => store.id === id) ? id : null;
  const own = live(product.storeId);
  const here = live(chosen) ?? own;
  return here === null ? null : { storeId: here, on: here === own };
}

/**
 * What pressing Always buy here does. Turned on, its store becomes the product's, and the item keeps its choice.
 * Turned off, the product is for any store again. The server then moves every unchecked item of it there, so an
 * unchecked item's choice follows. Otherwise the editor's later save would pin the item back, or not, depending on
 * whether the board had refreshed by then. A checked item keeps its store on the server, so it keeps its choice too,
 * and a save doesn't free what the server left alone.
 *
 * @param state - The state the switch showed when pressed.
 * @param checked - Whether the item being edited is checked off.
 * @returns The product's new store, and whether the item's choice goes back to any store.
 */
export function pressAlwaysBuyHere(state: AlwaysBuyHere, checked: boolean): AlwaysBuyHerePress {
  return state.on
    ? { productStoreId: null, freesItem: !checked }
    : { productStoreId: state.storeId, freesItem: false };
}
