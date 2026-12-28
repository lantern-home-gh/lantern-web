// mirror.test.ts: the mirror's plan: linked items changed when they differ, unlinked ones taking over remote items with
// their text or added, checked ones never added, and everything else removed; and new items matched after adds.

import { describe, expect, it } from "vitest";
import { matchAdded, planMirror, type WantedItem } from "./mirror";

const want = (itemId: string, summary: string, done = false): WantedItem => ({
  itemId,
  summary,
  done,
});

describe("planMirror", () => {
  it("LST-6: leaves a matching list alone, and changes a linked item whose text or check differs", () => {
    const plan = planMirror(
      [want("milk", "Milk"), want("eggs", "6 Eggs", true)],
      [
        { id: "r1", summary: "Milk", done: false },
        { id: "r2", summary: "Eggs", done: false },
      ],
      new Map([
        ["milk", "r1"],
        ["eggs", "r2"],
      ]),
    );
    expect(plan.removes).toEqual([]);
    expect(plan.adds).toEqual([]);
    expect(plan.updates).toEqual([{ remoteId: "r2", item: want("eggs", "6 Eggs", true) }]);
    expect([...plan.kept]).toEqual([
      ["milk", "r1"],
      ["eggs", "r2"],
    ]);
  });

  // Lantern is the master: what was made in the other service, or is gone from Lantern, goes there too.
  it("LST-6: removes remote items made there or for items gone from Lantern, and adds unchecked new ones", () => {
    const plan = planMirror(
      [want("bread", "Bread"), want("jam", "Jam", true)],
      [
        { id: "r1", summary: "Cleared in Lantern", done: true },
        { id: "r2", summary: "Added in Home Assistant", done: false },
      ],
      new Map([["gone", "r1"]]),
    );
    expect(plan.removes).toEqual(["r1", "r2"]);
    // A checked item without a remote item isn't added only to be marked done.
    expect(plan.adds).toEqual([want("bread", "Bread")]);
    expect(plan.updates).toEqual([]);
  });

  // A run that stopped after adding but before saving its links, or a list that had the item already: no churn.
  it("LST-6: lets an unlinked item take over a remote item with its text, once, after the links are placed", () => {
    const plan = planMirror(
      [want("a", "Milk"), want("b", "Milk"), want("c", "Milk", true)],
      [
        { id: "r1", summary: "Milk", done: false },
        { id: "r2", summary: "Milk", done: false },
      ],
      new Map([["b", "r2"]]),
    );
    expect([...plan.kept]).toEqual([
      ["b", "r2"],
      ["a", "r1"],
    ]);
    expect(plan.adds).toEqual([]);
    expect(plan.removes).toEqual([]);
  });

  it("LST-6: adds again an item whose remote item was removed there, and never links two items to one", () => {
    const plan = planMirror(
      [want("a", "Milk"), want("b", "Oats")],
      [{ id: "r1", summary: "Tea", done: false }],
      new Map([
        ["a", "gone"],
        ["b", "r1"],
      ]),
    );
    expect(plan.adds).toEqual([want("a", "Milk")]);
    expect(plan.updates).toEqual([{ remoteId: "r1", item: want("b", "Oats") }]);
    const shared = planMirror(
      [want("a", "Milk"), want("b", "Milk")],
      [{ id: "r1", summary: "Milk", done: false }],
      new Map([
        ["a", "r1"],
        ["b", "r1"],
      ]),
    );
    expect([...shared.kept]).toEqual([["a", "r1"]]);
    expect(shared.adds).toEqual([want("b", "Milk")]);
  });
});

describe("matchAdded", () => {
  it("LST-6: gives each added item a new remote item with its text, in order, and leaves out one without", () => {
    const matched = matchAdded(
      [want("a", "Milk"), want("b", "Milk"), want("c", "Tea")],
      new Set(["old"]),
      [
        { id: "old", summary: "Milk", done: false },
        { id: "n1", summary: "Milk", done: false },
        { id: "n2", summary: "Milk", done: false },
      ],
    );
    expect([...matched]).toEqual([
      ["a", "n1"],
      ["b", "n2"],
    ]);
  });
});
