// cook-state.test.ts: cook mode's progress: steps stop at both ends, ticks toggle, and what's kept in storage comes
// back as it was, or as the start when it doesn't read.

import { describe, expect, it } from "vitest";
import { COOK_START, cookReducer, fitCookState, readCookState, writeCookState } from "./cook-state";

/**
 * A Storage with nothing but what the test puts in it.
 *
 * @returns The storage.
 */
function memoryStorage(): Storage {
  const items = new Map<string, string>();
  return {
    get length() {
      return items.size;
    },
    clear: () => {
      items.clear();
    },
    getItem: (key) => items.get(key) ?? null,
    key: (index) => [...items.keys()][index] ?? null,
    removeItem: (key) => {
      items.delete(key);
    },
    setItem: (key, value) => {
      items.set(key, value);
    },
  };
}

describe("cookReducer", () => {
  it("MEAL-6: steps forward and back, stopping at the first and the last step", () => {
    let state = cookReducer(COOK_START, { type: "back" });
    expect(state.step).toBe(0);
    for (let press = 0; press < 5; press += 1) {
      state = cookReducer(state, { type: "next", steps: 3 });
    }
    expect(state.step).toBe(2);
    expect(cookReducer(state, { type: "go", step: 9, steps: 3 }).step).toBe(2);
  });

  it("MEAL-6: ticks an ingredient off, and back on", () => {
    const ticked = cookReducer(COOK_START, { type: "tick", ingredient: 2 });
    expect(cookReducer(ticked, { type: "tick", ingredient: 0 }).ticked).toEqual([0, 2]);
    expect(cookReducer(ticked, { type: "tick", ingredient: 2 }).ticked).toEqual([]);
  });
});

describe("fitCookState", () => {
  // The recipe was edited while it was being cooked: the kept step and ticks must still point into it.
  it("MEAL-6: keeps the step and the ticks inside a recipe that has shrunk since", () => {
    const kept = { step: 7, ticked: [0, 3, 5] };
    expect(fitCookState(kept, 4, 4)).toEqual({ step: 3, ticked: [0, 3] });
    expect(fitCookState(kept, 0, 0)).toEqual({ step: 0, ticked: [] });
  });
});

describe("the kept progress", () => {
  // A reload comes back to the same step: the progress is kept per recipe for the tab.
  it("MEAL-6: comes back as it was kept", () => {
    const storage = memoryStorage();
    const state = { step: 3, ticked: [1, 4] };
    writeCookState("soup", state, storage);
    expect(readCookState("soup", storage)).toEqual(state);
    expect(readCookState("stew", storage)).toEqual(COOK_START);
  });

  it("starts over when what's kept doesn't read, or there's no storage", () => {
    const storage = memoryStorage();
    storage.setItem("lantern.cook.soup", "{not json");
    expect(readCookState("soup", storage)).toEqual(COOK_START);
    storage.setItem("lantern.cook.soup", JSON.stringify({ step: -1, ticked: [] }));
    expect(readCookState("soup", storage)).toEqual(COOK_START);
    expect(readCookState("soup", undefined)).toEqual(COOK_START);
  });
});
