// reorder.test.ts: moving list items: the intent for a new place names its neighbours within the run, a move to where
// the item already is sends nothing, and a drag lands by the rows' middles.

import { describe, expect, it } from "vitest";
import { dropIndex, moveTo } from "./reorder";

const RUN = ["bread", "milk", "eggs"];

describe("moveTo", () => {
  it("LST-3: names the neighbours of the new place", () => {
    expect(moveTo(RUN, "eggs", 1)).toEqual({ afterId: "bread", beforeId: "milk" });
    expect(moveTo(RUN, "bread", 2)).toEqual({ afterId: "eggs", beforeId: null });
  });

  it("moves to the top after nothing", () => {
    expect(moveTo(RUN, "eggs", 0)).toEqual({ afterId: null, beforeId: "bread" });
  });

  it("sends nothing for the place the item is in, and clamps a place past either end", () => {
    expect(moveTo(RUN, "milk", 1)).toBeNull();
    expect(moveTo(RUN, "bread", -3)).toBeNull();
    expect(moveTo(RUN, "milk", 9)).toEqual({ afterId: "eggs", beforeId: null });
    expect(moveTo(RUN, "flour", 0)).toBeNull();
  });
});

describe("dropIndex", () => {
  it("counts the middles above the pointer", () => {
    const middles = [20, 60, 100];
    expect(dropIndex(middles, 5)).toBe(0);
    expect(dropIndex(middles, 61)).toBe(2);
    expect(dropIndex(middles, 200)).toBe(3);
  });
});
