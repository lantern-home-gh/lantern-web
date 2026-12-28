// always-buy.test.ts: Always buy here's state in a grocery item's editor: when it shows, which store it is about, whether
// it is on, and what a press changes.

import { describe, expect, it } from "vitest";
import { alwaysBuyHere, pressAlwaysBuyHere } from "./always-buy";

const COSTCO = "00000000-0000-7000-8000-00000000a001";
const MARKET = "00000000-0000-7000-8000-00000000a002";
const GONE = "00000000-0000-7000-8000-00000000a003";
const STORES = [{ id: COSTCO }, { id: MARKET }];

describe("Always buy here", () => {
  it("LST-9: doesn't show for an item without a product, or with neither a store chosen nor one of its product's", () => {
    expect(alwaysBuyHere(undefined, COSTCO, STORES)).toBeNull();
    expect(alwaysBuyHere({ storeId: null }, null, STORES)).toBeNull();
    // An answer from before products had stores reads as any store.
    expect(alwaysBuyHere({}, null, STORES)).toBeNull();
  });

  it("LST-9: is off for a store chosen that isn't the product's, and on for the product's own", () => {
    expect(alwaysBuyHere({ storeId: null }, COSTCO, STORES)).toEqual({
      storeId: COSTCO,
      on: false,
    });
    expect(alwaysBuyHere({ storeId: COSTCO }, COSTCO, STORES)).toEqual({
      storeId: COSTCO,
      on: true,
    });
    // An item pinned to another store than its product's: turning it on would move the product there.
    expect(alwaysBuyHere({ storeId: COSTCO }, MARKET, STORES)).toEqual({
      storeId: MARKET,
      on: false,
    });
  });

  it("LST-9: is about the product's own store, on, while the item is for any store", () => {
    expect(alwaysBuyHere({ storeId: COSTCO }, null, STORES)).toEqual({ storeId: COSTCO, on: true });
  });

  it("LST-9: counts a store that was deleted as none, as the server already does", () => {
    expect(alwaysBuyHere({ storeId: GONE }, null, STORES)).toBeNull();
    expect(alwaysBuyHere({ storeId: GONE }, MARKET, STORES)).toEqual({
      storeId: MARKET,
      on: false,
    });
    expect(alwaysBuyHere({ storeId: COSTCO }, GONE, STORES)).toEqual({ storeId: COSTCO, on: true });
  });

  it("LST-9: turned on, makes its store the product's and leaves the item's choice; turned off, frees both", () => {
    expect(pressAlwaysBuyHere({ storeId: COSTCO, on: false }, false)).toEqual({
      productStoreId: COSTCO,
      freesItem: false,
    });
    // Guards against the item being pinned back to the store the product just left, by the editor's later save.
    expect(pressAlwaysBuyHere({ storeId: COSTCO, on: true }, false)).toEqual({
      productStoreId: null,
      freesItem: true,
    });
  });

  it("LST-9: turned off on a checked item, frees the product but leaves the item's choice, as the server does", () => {
    // The server moves only unchecked items; freeing a checked one's choice would make the editor's save clear a store
    // the server deliberately kept.
    expect(pressAlwaysBuyHere({ storeId: COSTCO, on: true }, true)).toEqual({
      productStoreId: null,
      freesItem: false,
    });
    expect(pressAlwaysBuyHere({ storeId: COSTCO, on: false }, true)).toEqual({
      productStoreId: COSTCO,
      freesItem: false,
    });
  });
});
