// spend-draft.test.ts: quick add's row: the "42.50 costco" shortcut, choosing a merchant and its proportions, the
// combobox's choices, and what Enter sends online and offline.

import type { BudgetMerchant } from "@app/shared";
import { describe, expect, it } from "vitest";
import {
  memoNote,
  merchantOptions,
  resolveTyped,
  spendRequest,
  splitShortcut,
  startSpend,
  withAmount,
  withMerchant,
  withNewMerchant,
  withQuery,
  type SpendDraft,
} from "./spend-draft";

const GB = { currency: "GBP", locale: "en-GB" };
const ME = "0190f3a0-0000-7000-8000-000000000001";
const SAM = "0190f3a0-0000-7000-8000-000000000002";
const GROCERIES = "0190f3a0-0000-7000-8000-0000000000c1";
const HOUSEHOLD = "0190f3a0-0000-7000-8000-0000000000c2";
const SALARY = "0190f3a0-0000-7000-8000-0000000000c3";
const KINDS: Record<string, "expense" | "income"> = {
  [GROCERIES]: "expense",
  [HOUSEHOLD]: "expense",
  [SALARY]: "income",
};

const merchant = (
  id: string,
  name: string,
  extra: Partial<BudgetMerchant> = {},
): BudgetMerchant => ({ id, name, archived: false, aliases: [], parts: [], split: null, ...extra });
const COSTCO = merchant("0190f3a0-0000-7000-8000-0000000000a1", "Costco", {
  aliases: [
    {
      id: "0190f3a0-0000-7000-8000-0000000000b1",
      kind: "exact",
      pattern: "costco whse",
      learned: false,
    },
  ],
  parts: [
    { categoryId: GROCERIES, share: 8000 },
    { categoryId: HOUSEHOLD, share: 2000 },
  ],
  split: { mode: "equal", others: [{ memberId: SAM }] },
});
const CORNER = merchant("0190f3a0-0000-7000-8000-0000000000a2", "Corner Shop");
const TESCO = merchant("0190f3a0-0000-7000-8000-0000000000a3", "Tesco", {
  parts: [{ categoryId: GROCERIES, share: 10_000 }],
});
const MERCHANTS = [COSTCO, CORNER, TESCO];
let keys = 0;
const keyOf = () => {
  keys += 1;
  return `key${String(keys)}`;
};
const context = (online = true) => ({
  id: "0190f3a0-0000-7000-8000-0000000000e1",
  payerId: ME,
  merchants: MERCHANTS,
  kindOf: (id: string) => KINDS[id],
  money: GB,
  online,
});
const start = (categoryId = "") => startSpend("2026-11-15", "first", categoryId);
const typed = (amount: string, draft: SpendDraft = start()) => withAmount(draft, amount, GB).draft;

describe("quick add's row", () => {
  it('BUD-9: reads "42.50 costco" as an amount, arithmetic too, and words for the merchant\'s search', () => {
    expect(splitShortcut("42.50 costco bath", GB)).toEqual({
      amount: "42.50",
      words: "costco bath",
    });
    expect(splitShortcut("12 + 3 tesco", GB)).toEqual({ amount: "12 + 3", words: "tesco" });
    expect(splitShortcut("42.50", GB)).toBeNull();
    expect(splitShortcut("costco 42.50", GB)).toBeNull();
    expect(splitShortcut("4x2 costco", GB)).toBeNull();
    const moved = withAmount(start(), "42.50 costco", GB);
    expect(moved.moved).toBe(true);
    expect(moved.draft).toMatchObject({ amount: "42.50", query: "costco" });
  });

  it("BUD-9: fills the merchant's proportions and keeps the typed payee when the merchant was suggested from it", () => {
    const chosen = withMerchant(
      { ...typed("200"), query: "costco bath" },
      COSTCO,
      "suggested",
      GB,
      keyOf,
    );
    expect(chosen).toMatchObject({
      query: "Costco",
      merchantId: COSTCO.id,
      payee: "costco bath",
      fromMerchant: true,
    });
    expect(chosen.parts.map((part) => [part.categoryId, part.text])).toEqual([
      [GROCERIES, "160.00"],
      [HOUSEHOLD, "40.00"],
    ]);
    // Picked from the list, the merchant's own name is the payee.
    expect(withMerchant(typed("200"), COSTCO, "picked", GB, keyOf).payee).toBeNull();
    // Typing in the field lets the merchant go, and its parts go back to the row's start.
    const cleared = withQuery(chosen, "Cost", GB);
    expect(cleared).toMatchObject({ merchantId: null, fromMerchant: false });
    expect(cleared.parts.map((part) => [part.categoryId, part.text])).toEqual([["", "200.00"]]);
  });

  it("BUD-9: a Month row's quick add starts with its category, which a merchant without proportions keeps", () => {
    const row = typed("12.50", start(GROCERIES));
    expect(row.parts.map((part) => [part.categoryId, part.text])).toEqual([[GROCERIES, "12.50"]]);
    expect(withMerchant(row, CORNER, "picked", GB, keyOf).parts).toEqual(row.parts);
  });

  it("BUD-9: lists recent merchants first, then the one the text names or resembles, then names holding it, then New merchant…", () => {
    const empty = merchantOptions("", MERCHANTS, [TESCO.id], true);
    expect(
      empty.options.map((option) =>
        option.kind === "merchant" ? option.merchant.name : option.kind,
      ),
    ).toEqual(["Tesco", "Corner Shop", "Costco"]);
    expect(empty.highlight).toBeNull();
    const costco = merchantOptions("costco whse 0456", MERCHANTS, [], true);
    expect(costco.options[0]).toMatchObject({
      kind: "merchant",
      why: "alias",
      merchant: { name: "Costco" },
    });
    expect(costco.highlight).toBe(0);
    const co = merchantOptions("co", MERCHANTS, [CORNER.id], true);
    expect(
      co.options.map((option) => (option.kind === "merchant" ? option.merchant.name : option.name)),
    ).toEqual(["Corner Shop", "Costco", "Tesco", "Co"]);
    // Offline there's no New merchant…, and a merchant's own name offers none either.
    expect(merchantOptions("corner cafe", MERCHANTS, [], false).options).toEqual([]);
    expect(
      merchantOptions("tesco", MERCHANTS, [], true).options.map((option) => option.kind),
    ).toEqual(["merchant"]);
    // Archived merchants aren't offered.
    expect(merchantOptions("", [{ ...CORNER, archived: true }], [], true).options).toEqual([]);
  });

  it("BUD-9: Enter files a typed payee by the merchant it suggests, split by the adult's own split on each part, learning the payee", () => {
    const row = resolveTyped({ ...typed("200"), query: "costco" }, MERCHANTS, GB, keyOf);
    expect(row).toMatchObject({ merchantId: COSTCO.id, how: "suggested", payee: "costco" });
    const request = spendRequest(row, context());
    expect(request).toEqual({
      entry: {
        id: "0190f3a0-0000-7000-8000-0000000000e1",
        date: "2026-11-15",
        amount: 20_000,
        payee: "costco",
        note: null,
        merchantId: COSTCO.id,
        learnAlias: true,
        parts: [
          {
            categoryId: GROCERIES,
            amount: 16_000,
            split: [
              { memberId: ME, amount: 8000 },
              { memberId: SAM, amount: 8000 },
            ],
          },
          {
            categoryId: HOUSEHOLD,
            amount: 4000,
            split: [
              { memberId: ME, amount: 2000 },
              { memberId: SAM, amount: 2000 },
            ],
          },
        ],
      },
      merchant: null,
    });
  });

  it("BUD-9: sends a lone part as one category, an amount typed and a category chosen without any merchant", () => {
    const row = { ...typed("4.20", start(GROCERIES)), query: "market stall" };
    expect(spendRequest(resolveTyped(row, MERCHANTS, GB, keyOf), context())).toEqual({
      entry: {
        id: "0190f3a0-0000-7000-8000-0000000000e1",
        date: "2026-11-15",
        amount: 420,
        payee: "market stall",
        note: null,
        merchantId: null,
        categoryId: GROCERIES,
      },
      merchant: null,
    });
  });

  it("BUD-9: online, a new merchant is added first with the parts as its proportions; offline its name is only the payee", () => {
    const row = withNewMerchant(
      { ...typed("10", start(GROCERIES)), query: "corner cafe" },
      "Corner Cafe",
    );
    const online = spendRequest(row, context(true));
    expect(online).toMatchObject({
      entry: { payee: "corner cafe", merchantId: null, learnAlias: true, categoryId: GROCERIES },
      merchant: {
        name: "Corner Cafe",
        patterns: [],
        parts: [{ categoryId: GROCERIES, share: 10_000 }],
      },
    });
    const offline = spendRequest(row, context(false));
    expect(offline).toMatchObject({
      entry: { payee: "corner cafe", merchantId: null },
      merchant: null,
    });
    expect("entry" in offline && "learnAlias" in offline.entry).toBe(false);
  });

  it("BUD-9: holds Enter back without an amount, a category, or parts adding up, and never splits income", () => {
    expect(spendRequest(start(GROCERIES), context())).toEqual({ problem: "amount" });
    expect(spendRequest(typed("10"), context())).toEqual({ problem: "category" });
    const salary = spendRequest(
      withMerchant(
        typed("1000", start(SALARY)),
        { ...CORNER, split: COSTCO.split },
        "picked",
        GB,
        keyOf,
      ),
      context(),
    );
    expect(salary).toMatchObject({ entry: { categoryId: SALARY } });
    expect("entry" in salary && "split" in salary.entry).toBe(false);
  });
});

// #1888: quick add takes a memo, which the queued create sends as the transaction's note.
describe("quick add's memo", () => {
  it("BUD-6: starts empty and sends a memo typed as the note, trimmed, and none when blank", () => {
    expect(start().memo).toBe("");
    const memo = (text: string) => {
      const row = { ...typed("12.50", start(GROCERIES)), query: "Corner shop", memo: text };
      const request = spendRequest(row, context());
      return "entry" in request ? request.entry.note : "problem";
    };
    expect(memo("  Milk and bread ")).toBe("Milk and bread");
    expect(memo("")).toBeNull();
    expect(memo("   ")).toBeNull();
  });

  it("BUD-6: keeps a memo within what a note holds, and keeps it through the row's other changes", () => {
    expect(memoNote("x".repeat(1200))).toHaveLength(1000);
    const row = withQuery({ ...start(), memo: "For the trip" }, "costco", GB);
    expect(row.memo).toBe("For the trip");
  });
});

// #1888: "If I am entering a merchant here, the category should not change from the one I am currently working under."
describe("quick add under a category", () => {
  const under = () => startSpend("2026-11-15", "first", GROCERIES, true);

  it("BUD-9: keeps the category a merchant is chosen under, with the merchant, its split, and the learned payee", () => {
    const row = withMerchant(
      { ...typed("200", under()), query: "costco bath" },
      COSTCO,
      "suggested",
      GB,
      keyOf,
    );
    expect(row).toMatchObject({ merchantId: COSTCO.id, payee: "costco bath", fromMerchant: false });
    expect(row.parts.map((part) => part.categoryId)).toEqual([GROCERIES]);
    const request = spendRequest(row, context());
    expect(request).toMatchObject({
      entry: {
        categoryId: GROCERIES,
        merchantId: COSTCO.id,
        learnAlias: true,
        split: [
          { memberId: ME, amount: 10_000 },
          { memberId: SAM, amount: 10_000 },
        ],
      },
    });
  });

  it("BUD-9: still spreads over the merchant's proportions in the Month page's own quick add", () => {
    const row = withMerchant(typed("200", start(GROCERIES)), COSTCO, "picked", GB, keyOf);
    expect(row.parts.map((part) => part.categoryId)).toEqual([GROCERIES, HOUSEHOLD]);
  });
});
