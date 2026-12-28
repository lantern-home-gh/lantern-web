// duplicates.test.ts: the duplicate finder's local pairing, which keeps unlikely pairs from the provider: word order,
// one name inside another, and typos are asked about; pairs already judged, or kept apart, are not asked again.

import { describe, expect, it } from "vitest";
import {
  MAX_PAIRS,
  candidatePairs,
  mayBeSame,
  rulePairs,
  type Candidate,
  type Judged,
} from "./duplicates";

const product = (id: string, name: string, category: string | null = null): Candidate => ({
  id,
  name,
  category,
});

describe("mayBeSame", () => {
  it.each([
    ["crushed tomato", "tomato crushed"],
    ["parmesan", "parmesan cheese"],
    ["spring onion", "spring onions"],
    ["tomatos", "tomato"],
    ["chickpea", "chickpeas"],
  ])("AI-7: asks about %j and %j", (a, b) => {
    expect(mayBeSame(a, b)).toBe(true);
  });

  it.each([
    ["milk", "bread"],
    ["rice", "dice"],
    ["chicken stock", "beef stock"],
    ["", "salt"],
  ])("AI-7: doesn't ask about %j and %j", (a, b) => {
    expect(mayBeSame(a, b)).toBe(false);
  });
});

describe("candidatePairs", () => {
  const products = [
    product("b", "Tomatoes, crushed", "Pantry"),
    product("a", "Crushed tomatoes", "Pantry"),
    product("c", "Parmesan"),
    product("d", "Parmesan cheese"),
    product("e", "Bread"),
  ];

  it("AI-7: pairs what may be one thing, the lower id first", async () => {
    const pairs = await candidatePairs(products, new Map());
    expect(pairs.map((pair) => [pair.product.id, pair.other.id])).toEqual([
      ["a", "b"],
      ["c", "d"],
    ]);
  });

  // Each night's sweep would otherwise send the same pairs again, and pay for them.
  it("leaves out a pair judged for the same names, and asks again after a rename", async () => {
    const judged = new Map<string, Judged>([
      [
        "a:b",
        {
          productName: "crushed tomato",
          otherName: "tomatoes crushed",
          keptApart: false,
          judge: "ai",
        },
      ],
      ["c:d", { productName: "parmesan", otherName: "old name", keptApart: false, judge: "ai" }],
    ]);
    const pairs = await candidatePairs(products, judged);
    expect(pairs.map((pair) => [pair.product.id, pair.other.id])).toEqual([["c", "d"]]);
  });

  it("AI-7: never asks about a pair an adult kept apart, renamed or not", async () => {
    const judged = new Map<string, Judged>([
      ["c:d", { productName: "something else", otherName: "else", keptApart: true, judge: "ai" }],
    ]);
    expect((await candidatePairs(products, judged)).map((pair) => pair.product.id)).toEqual(["a"]);
  });

  // The AI makes the rules better: it gets one look at each of their flags, then its own verdict stands.
  it("AI-7: sends a close pair the rules flagged once, and not again once the AI has judged it", async () => {
    const flagged = new Map<string, Judged>([
      [
        "c:d",
        { productName: "parmesan", otherName: "parmesan cheese", keptApart: false, judge: "rules" },
      ],
    ]);
    expect((await candidatePairs(products, flagged)).map((pair) => pair.product.id)).toEqual([
      "a",
      "c",
    ]);
    const decided = new Map<string, Judged>([
      [
        "c:d",
        { productName: "parmesan", otherName: "parmesan cheese", keptApart: false, judge: "ai" },
      ],
    ]);
    expect((await candidatePairs(products, decided)).map((pair) => pair.product.id)).toEqual(["a"]);
  });

  it("looks only at the products given, when some are", async () => {
    const pairs = await candidatePairs(products, new Map(), new Set(["d"]));
    expect(pairs.map((pair) => [pair.product.id, pair.other.id])).toEqual([["c", "d"]]);
  });

  it("stops at the run's limit", async () => {
    // Forty products of one name: 780 pairs that may be one thing.
    const many = Array.from({ length: 40 }, (_value, index) =>
      product(String(index).padStart(3, "0"), "salt"),
    );
    expect(await candidatePairs(many, new Map())).toHaveLength(MAX_PAIRS);
  });
});

describe("rulePairs", () => {
  const products: Candidate[] = [
    product("a", "Chilli flakes"),
    product("b", "chili flakes"),
    product("c", "Basil"),
    product("d", "fresh basil"),
    product("e", "chocolate milk"),
    product("f", "milk chocolate"),
  ];

  it("LST-11: merges the sure pairs and flags the close ones, sure first, and passes over the rest", async () => {
    expect(
      (await rulePairs(products, new Map())).map(({ pair, verdict }) => [
        pair.product.id,
        pair.other.id,
        verdict,
      ]),
    ).toEqual([
      ["a", "b", "same"],
      ["c", "d", "close"],
    ]);
  });

  // A flag the AI took off the list, or one already open, isn't raised again each night.
  it("LST-11: doesn't flag a pair judged for the same names, but still merges a sure one", async () => {
    const judged = new Map<string, Judged>([
      [
        "a:b",
        { productName: "chilli flake", otherName: "chili flake", keptApart: false, judge: "ai" },
      ],
      ["c:d", { productName: "basil", otherName: "fresh basil", keptApart: false, judge: "ai" }],
    ]);
    expect((await rulePairs(products, judged)).map(({ verdict }) => verdict)).toEqual(["same"]);
  });

  it("LST-11: never merges or flags a pair an adult kept apart", async () => {
    const judged = new Map<string, Judged>([
      ["a:b", { productName: "x", otherName: "y", keptApart: true, judge: "rules" }],
      ["c:d", { productName: "x", otherName: "y", keptApart: true, judge: "rules" }],
    ]);
    expect(await rulePairs(products, judged)).toEqual([]);
  });

  // The comparison yields to the event loop every few thousand pairs; what it finds mustn't change across a yield.
  it("finds pairs past the points where it yields", async () => {
    const many = Array.from({ length: 120 }, (_value, index) =>
      product(String(index).padStart(3, "0"), `item ${String(index)}x${String(index * 7919)}`),
    );
    const all = [...many, product("y1", "Crushed tomatoes"), product("y2", "crushed tomato")];
    expect(
      (await rulePairs(all, new Map())).map(({ pair }) => [pair.product.id, pair.other.id]),
    ).toEqual([["y1", "y2"]]);
  });

  it("LST-11: looks only at the products given, when some are", async () => {
    expect(
      (await rulePairs(products, new Map(), new Set(["d"]))).map(({ pair }) => pair.other.id),
    ).toEqual(["d"]);
  });
});
