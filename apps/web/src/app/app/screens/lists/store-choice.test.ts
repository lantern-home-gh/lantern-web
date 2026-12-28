// store-choice.test.ts: the store a list is shown for on this device: remembered per list, cleared back to none, and
// anything unreadable in storage counting as no choice.

import { afterEach, describe, expect, it, vi } from "vitest";
import { STORE_CHOICES_KEY, chooseStore, parseStoreChoices } from "./store-choice";

const GROCERY = "00000000-0000-7000-8000-000000000001";
const PARTY = "00000000-0000-7000-8000-000000000002";
const SHOP = "00000000-0000-7000-8000-00000000a001";

/**
 * A storage stand-in, as the unit tests run without a DOM.
 *
 * @returns Its `getItem`, `setItem`, and `removeItem`, over a map.
 */
function fakeStorage() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
    removeItem: (key: string) => values.delete(key),
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("store choices", () => {
  it("LST-9: remembers a store per list on this device, and forgets it for none", () => {
    const storage = fakeStorage();
    vi.stubGlobal("window", { localStorage: storage });
    chooseStore(GROCERY, SHOP);
    chooseStore(PARTY, SHOP);
    chooseStore(PARTY, null);
    expect([...parseStoreChoices(storage.getItem(STORE_CHOICES_KEY))]).toEqual([[GROCERY, SHOP]]);
  });

  it("reads anything unreadable in storage as no choice", () => {
    expect(parseStoreChoices(null).size).toBe(0);
    expect(parseStoreChoices("not json").size).toBe(0);
    expect(parseStoreChoices(JSON.stringify({ [GROCERY]: 7 })).size).toBe(0);
  });
});
