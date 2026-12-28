// receipt-suggestions.test.ts: what a receipt read for a transaction already there offers its editor, how using a
// suggestion changes the form, and a chosen file judged by its first bytes.

import { Temporal, type BudgetMerchant, type SpendingProposal } from "@app/shared";
import { describe, expect, it } from "vitest";
import { startSpend, type SpendDraft } from "@/components/budget/spend-draft";
import {
  applySuggestion,
  formParts,
  receiptFileType,
  receiptSuggestions,
  type ReceiptForm,
} from "./receipt-suggestions";

const money = { currency: "USD", locale: "en-US" };
const GROCERIES = "00000000-0000-7000-8000-000000000001";
const HOUSEHOLD = "00000000-0000-7000-8000-000000000002";
const COSTCO = "00000000-0000-7000-8000-0000000000c0";

/**
 * A transaction's form as the editor opens it: $60.00 at Springfield on 2 March, all Groceries.
 *
 * @returns The form.
 */
function form(): ReceiptForm {
  const bill: SpendDraft = {
    ...startSpend("2031-03-02", "part-1", GROCERIES),
    amount: "60.00",
  };
  return { bill, payee: "SPRINGFIELD #482" };
}

/**
 * A receipt as the AI read it.
 *
 * @param change - What differs from the form.
 * @returns The receipt's spending.
 */
function receipt(change: Partial<SpendingProposal> = {}): SpendingProposal {
  return {
    payee: "SPRINGFIELD #482",
    date: Temporal.PlainDate.from("2031-03-02"),
    amount: 6_000,
    categoryId: GROCERIES,
    parts: [],
    merchantId: null,
    ...change,
  };
}

let keys = 0;
const context = {
  money,
  merchants: [{ id: COSTCO, name: "Costco", parts: [], split: null } as unknown as BudgetMerchant],
  newKey: () => {
    keys += 1;
    return `new-${String(keys)}`;
  },
};

describe("receiptSuggestions", () => {
  it("BUD-8: offers nothing when the receipt agrees with the form (#2040)", () => {
    expect(receiptSuggestions(receipt(), form(), money)).toEqual([]);
  });

  it("BUD-8: offers each value that differs, in the form's order", () => {
    const read = receipt({
      amount: 6_794,
      merchantId: COSTCO,
      payee: "Costco Wholesale",
      date: Temporal.PlainDate.from("2031-03-01"),
      categoryId: GROCERIES,
      parts: [
        { categoryId: GROCERIES, amount: 5_210 },
        { categoryId: HOUSEHOLD, amount: 1_584 },
      ],
    });
    expect(receiptSuggestions(read, form(), money).map((one) => one.kind)).toEqual([
      "amount",
      "merchant",
      "payee",
      "date",
      "parts",
    ]);
  });

  it("BUD-8: leaves out a payee differing only in case, and categories the read didn't match", () => {
    const read = receipt({ payee: "springfield #482 ", amount: 6_794, categoryId: null });
    expect(receiptSuggestions(read, form(), money)).toEqual([{ kind: "amount", amount: 6_794n }]);
  });
});

describe("applySuggestion", () => {
  it("BUD-8: a new amount alone spreads over the parts as typing it would", () => {
    const next = applySuggestion(form(), { kind: "amount", amount: 6_794n }, context);
    expect(next.bill.amount).toBe("67.94");
    expect(formParts(next.bill, money)).toEqual([{ categoryId: GROCERIES, amount: 6_794n }]);
  });

  it("BUD-8: the categories bring the receipt's total, and a category already there keeps its part", () => {
    const next = applySuggestion(
      form(),
      {
        kind: "parts",
        parts: [
          { categoryId: GROCERIES, amount: 5_210n },
          { categoryId: HOUSEHOLD, amount: 1_584n },
        ],
      },
      context,
    );
    expect(next.bill.amount).toBe("67.94");
    expect(next.bill.parts.map((part) => [part.key, part.text])).toEqual([
      ["part-1", "52.10"],
      [expect.stringMatching(/^new-/), "15.84"],
    ]);
    // Once used, the receipt agrees with the form.
    const read = receipt({
      amount: 6_794,
      parts: [
        { categoryId: GROCERIES, amount: 5_210 },
        { categoryId: HOUSEHOLD, amount: 1_584 },
      ],
    });
    expect(receiptSuggestions(read, next, money)).toEqual([]);
  });

  it("BUD-8: a merchant leaves a saved transaction's parts as they are", () => {
    const next = applySuggestion(form(), { kind: "merchant", merchantId: COSTCO }, context);
    expect(next.bill.merchantId).toBe(COSTCO);
    expect(next.bill.parts).toEqual(form().bill.parts);
  });

  it("BUD-8: the payee and the day only change their own fields", () => {
    const payee = applySuggestion(form(), { kind: "payee", payee: "Costco" }, context);
    expect(payee).toEqual({ ...form(), payee: "Costco" });
    const day = applySuggestion(form(), { kind: "date", date: "2031-03-01" }, context);
    expect(day.bill.date).toBe("2031-03-01");
  });
});

describe("receiptFileType", () => {
  it("BUD-8: judges a file by its first bytes, never its name", () => {
    expect(receiptFileType(new TextEncoder().encode("%PDF-1.7\n"))).toBe("application/pdf");
    expect(receiptFileType(Uint8Array.from([0xff, 0xd8, 0xff, 0xe0]))).toBe("image/jpeg");
    expect(receiptFileType(new TextEncoder().encode("<html><script>"))).toBeNull();
  });
});
