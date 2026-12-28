// whole-amount.test.ts: a transaction's whole amount beside a row's share or part, and how the row's amount is read.

import { describe, expect, it } from "vitest";
import { amountWords, wholeBeside } from "./whole-amount";

describe("the whole amount beside a share", () => {
  it("BUD-4, BUD-9: shows the whole beside a split's share or a bill's part, and nothing where the row shows it all", () => {
    expect(wholeBeside(5000n, 10_000n)).toBe(10_000n);
    expect(wholeBeside(10_000n, 10_000n)).toBeNull();
    // A refund's share, negative like its total.
    expect(wholeBeside(-2500n, -5000n)).toBe(-5000n);
  });

  it("BUD-4: reads both amounts out together, or the one alone", () => {
    const of = (total: string) => `of ${total}`;
    expect(amountWords("$50.00", "$100.00", of)).toBe("$50.00 of $100.00");
    expect(amountWords("$100.00", null, of)).toBe("$100.00");
  });
});
