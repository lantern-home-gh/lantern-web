// bill-parts.test.ts: a bill's parts filled from a merchant's proportions, kept adding up to the total as a part or
// the total changes, checked, and turned back into proportions.

import { describe, expect, it } from "vitest";
import {
  addPart,
  choosePartCategory,
  lonePart,
  partsFrom,
  partsLeft,
  partsProblem,
  proportionsOf,
  removePart,
  retotal,
  sameProportions,
  splitValueOf,
  typePart,
  type BillPart,
} from "./bill-parts";

const GB = { currency: "GBP", locale: "en-GB" };
const KINDS: Record<string, "expense" | "income"> = {
  groceries: "expense",
  household: "expense",
  shopping: "expense",
  salary: "income",
};
const kindOf = (id: string) => KINDS[id];
const COSTCO = [
  { categoryId: "groceries", share: 8000 },
  { categoryId: "household", share: 2000 },
];
const keyOf = (index: number) => `k${String(index)}`;
const texts = (parts: readonly BillPart[]) => parts.map((part) => part.text);

describe("a bill's parts", () => {
  // SPEC BUD-9's acceptance: a Costco bill of 200 at 80% and 20% shows 160 and 40.
  it("BUD-9: fills a merchant's proportions from the total, the odd cents in the largest part", () => {
    expect(texts(partsFrom(COSTCO, 20_000n, GB, keyOf))).toEqual(["160.00", "40.00"]);
    const thirds = [
      { categoryId: "groceries", share: 3333 },
      { categoryId: "household", share: 3334 },
      { categoryId: "shopping", share: 3333 },
    ];
    expect(texts(partsFrom(thirds, 100n, GB, keyOf))).toEqual(["0.33", "0.34", "0.33"]);
    expect(texts(partsFrom(COSTCO, null, GB, keyOf))).toEqual(["", ""]);
  });

  it("BUD-9: follows a new total by the proportions while no part is typed in", () => {
    const parts = partsFrom(COSTCO, 20_000n, GB, keyOf);
    expect(texts(retotal(parts, 25_000n, GB))).toEqual(["200.00", "50.00"]);
    expect(texts(retotal([lonePart("a", "groceries")], 4250n, GB))).toEqual(["42.50"]);
  });

  it("BUD-9: keeps a typed part, the difference going to the last part not typed in", () => {
    const parts = partsFrom(
      [
        { categoryId: "groceries", share: 7000 },
        { categoryId: "household", share: 2000 },
        { categoryId: "shopping", share: 1000 },
      ],
      10_000n,
      GB,
      keyOf,
    );
    const typed = typePart(parts, "k0", "50", 10_000n, GB);
    expect(texts(typed)).toEqual(["50", "20.00", "30.00"]);
    // The total changing after a part is typed moves only the last part not typed in.
    expect(texts(retotal(typed, 12_000n, GB))).toEqual(["50", "20.00", "50.00"]);
    // An amount that doesn't read changes no other part.
    expect(texts(typePart(typed, "k1", "2x", 10_000n, GB))).toEqual(["50", "2x", "30.00"]);
  });

  it("BUD-9: adds a part by hand that takes from the others once typed in, and gives a removed part's amount back", () => {
    const parts = partsFrom(COSTCO, 20_000n, GB, keyOf);
    const added = choosePartCategory(addPart(parts, "new"), "new", "shopping");
    expect(texts(added)).toEqual(["160.00", "40.00", ""]);
    const typed = typePart(added, "new", "15", 20_000n, GB);
    expect(texts(typed)).toEqual(["160.00", "25.00", "15"]);
    expect(texts(removePart(typed, "k1", 20_000n, GB))).toEqual(["185.00", "15"]);
    // The last part left follows the total again.
    const lone = removePart(removePart(typed, "k1", 20_000n, GB), "new", 20_000n, GB);
    expect(lone).toMatchObject([{ categoryId: "groceries", text: "200.00", touched: false }]);
  });

  it("BUD-9: says how much is left to file, and the first problem before sending", () => {
    const parts = typePart(
      typePart(partsFrom(COSTCO, 20_000n, GB, keyOf), "k0", "150", 20_000n, GB),
      "k1",
      "30",
      20_000n,
      GB,
    );
    expect(partsLeft(parts, 20_000n, GB)).toBe(2000n);
    expect(partsProblem(parts, 20_000n, kindOf, GB)).toBe("total");
    expect(partsProblem(partsFrom(COSTCO, 20_000n, GB, keyOf), 20_000n, kindOf, GB)).toBeNull();
    expect(partsProblem([lonePart("a")], 100n, kindOf, GB)).toBe("category");
    expect(
      partsProblem(
        [
          { ...lonePart("a", "groceries"), text: "50", touched: true },
          { ...lonePart("b", "salary"), text: "50", touched: true },
        ],
        10_000n,
        kindOf,
        GB,
      ),
    ).toBe("mixed_kinds");
    expect(partsProblem([{ ...lonePart("a", "groceries"), text: "1..2" }], 100n, kindOf, GB)).toBe(
      "part_amount",
    );
    // A row added and never used is left out, not a problem.
    const unused = addPart(partsFrom(COSTCO, 20_000n, GB, keyOf), "new");
    expect(partsProblem(unused, 20_000n, kindOf, GB)).toBeNull();
  });

  it("BUD-9: turns amounts back into proportions adding up to 10,000, the rest in the largest", () => {
    expect(
      proportionsOf([
        { categoryId: "groceries", amount: 16_000n },
        { categoryId: "household", amount: 4000n },
      ]),
    ).toEqual(COSTCO);
    const thirds = proportionsOf([
      { categoryId: "groceries", amount: 100n },
      { categoryId: "household", amount: 100n },
      { categoryId: "shopping", amount: 101n },
    ]);
    expect(thirds.reduce((sum, part) => sum + part.share, 0)).toBe(10_000);
    expect(thirds.map((part) => part.share)).toEqual([3322, 3322, 3356]);
    expect(proportionsOf([])).toEqual([]);
    expect(sameProportions(COSTCO, [...COSTCO].reverse())).toBe(true);
    expect(sameProportions(COSTCO, [{ categoryId: "groceries", share: 10_000 }])).toBe(false);
  });

  it("BUD-9: applies an adult's own split for the merchant to the split control", () => {
    expect(splitValueOf(null)).toEqual({ with: [], mode: "equal", entered: {} });
    expect(splitValueOf({ mode: "percent", others: [{ memberId: "sam", percent: 40 }] })).toEqual({
      with: ["sam"],
      mode: "percent",
      entered: { sam: "40" },
    });
  });
});
