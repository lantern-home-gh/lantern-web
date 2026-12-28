// merchant-draft.test.ts: a merchant's dialog fields on the first Merchants page: read from a merchant, checked, and
// sent as the API's bodies, keeping what the dialog doesn't edit.

import type { BudgetMerchant } from "@app/shared";
import { describe, expect, it } from "vitest";
import {
  draftOf,
  merchantNameFor,
  merchantPatch,
  merchantProblems,
  newMerchantBody,
  payeeWordsFor,
  type MerchantDraft,
} from "./merchant-draft";

const SAM = "0190f3a0-0000-7000-8000-000000000001";
const JO = "0190f3a0-0000-7000-8000-000000000002";
const GROCERIES = "0190f3a0-0000-7000-8000-0000000000c1";
const SHOPPING = "0190f3a0-0000-7000-8000-0000000000c2";

const BASE: MerchantDraft = {
  name: " Tesco ",
  pattern: " TESCO ",
  matchType: "contains",
  rows: [{ key: "a", categoryId: GROCERIES, percent: "100" }],
  splitMode: "none",
  others: [],
  percents: {},
};

// Costco as the demo seeds it: an exact text, a pattern, a text Alex learned, and two categories.
const COSTCO: BudgetMerchant = {
  id: "0190f3a0-0000-7000-8000-0000000000aa",
  name: "Costco",
  archived: false,
  aliases: [
    {
      id: "0190f3a0-0000-7000-8000-0000000000b1",
      kind: "exact",
      pattern: "costco whse",
      learned: false,
    },
    {
      id: "0190f3a0-0000-7000-8000-0000000000b2",
      kind: "regex",
      pattern: "^costco",
      learned: false,
    },
    {
      id: "0190f3a0-0000-7000-8000-0000000000b3",
      kind: "exact",
      pattern: "costco bath",
      learned: true,
    },
  ],
  parts: [
    { categoryId: GROCERIES, share: 8000 },
    { categoryId: SHOPPING, share: 2000 },
  ],
  split: { mode: "percent", others: [{ memberId: SAM, percent: 40 }] },
};

describe("BUD-9: a merchant's draft", () => {
  it("starts a new merchant from the words given, named from them", () => {
    expect(draftOf(undefined, "CORNER CAFE")).toMatchObject({
      name: "Corner Cafe",
      pattern: "CORNER CAFE",
      rows: [],
      splitMode: "none",
    });
  });

  it("starts from a merchant's first typed pattern, its proportions as rows, and its split", () => {
    expect(draftOf(COSTCO)).toMatchObject({
      name: "Costco",
      matchType: "regex",
      pattern: "^costco",
      rows: [
        { categoryId: GROCERIES, percent: "80" },
        { categoryId: SHOPPING, percent: "20" },
      ],
      splitMode: "percent",
      others: [SAM],
      percents: { [SAM]: "40" },
    });
  });

  it("marks a missing name, a split with nobody, and percentages past 100 or unread", () => {
    expect(merchantProblems({ ...BASE, name: "  ", pattern: "", rows: [] })).toEqual({
      name: true,
      proportions: null,
      others: false,
      percents: false,
    });
    expect(
      merchantProblems({ ...BASE, rows: [{ key: "a", categoryId: GROCERIES, percent: "90" }] })
        .proportions,
    ).toBe("total");
    expect(merchantProblems({ ...BASE, splitMode: "equal" }).others).toBe(true);
    const percent = { ...BASE, splitMode: "percent" as const, others: [SAM, JO] };
    expect(merchantProblems({ ...percent, percents: { [SAM]: "60", [JO]: "50,5" } }).percents).toBe(
      true,
    );
    expect(merchantProblems({ ...percent, percents: { [SAM]: "40", [JO]: "20,5" } }).percents).toBe(
      false,
    );
  });

  it("adds a merchant with its words, its one category at 100%, and the split", () => {
    expect(newMerchantBody({ ...BASE, splitMode: "equal", others: [SAM] })).toEqual({
      name: "Tesco",
      patterns: [{ kind: "contains", pattern: "TESCO" }],
      parts: [{ categoryId: GROCERIES, share: 10_000 }],
      split: { mode: "equal", others: [{ memberId: SAM }] },
    });
    expect(newMerchantBody({ ...BASE, pattern: " ", rows: [] })).toMatchObject({
      patterns: [],
      parts: [],
    });
  });

  it("changes the edited pattern, keeps the exact text, never sends the learned one, and sends the proportions", () => {
    const draft = {
      ...draftOf(COSTCO),
      pattern: "costco wholesale",
      matchType: "contains" as const,
    };
    expect(merchantPatch(draft, COSTCO)).toEqual({
      name: "Costco",
      patterns: [
        { kind: "exact", pattern: "costco whse" },
        { kind: "contains", pattern: "costco wholesale" },
      ],
      parts: [
        { categoryId: GROCERIES, share: 8000 },
        { categoryId: SHOPPING, share: 2000 },
      ],
    });
    // One row at 100% replaces the proportions.
    expect(
      merchantPatch(
        { ...draft, rows: [{ key: "a", categoryId: SHOPPING, percent: "100" }] },
        COSTCO,
      ).parts,
    ).toEqual([{ categoryId: SHOPPING, share: 10_000 }]);
  });

  it("offers a merchant for a payee's first two words without digits (#1606), capitalized as its name", () => {
    expect(payeeWordsFor("TESCO STORES 2041")).toBe("TESCO STORES");
    expect(payeeWordsFor("PAYPAL *SPOTIFY, LONDON")).toBe("PAYPAL *SPOTIFY");
    expect(payeeWordsFor("  Café Luna  ")).toBe("Café Luna");
    expect(payeeWordsFor("4421 CARD PAYMENT")).toBe("");
    expect(merchantNameFor("TESCO STORES")).toBe("Tesco Stores");
  });
});
