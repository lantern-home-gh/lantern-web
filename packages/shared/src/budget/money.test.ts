// money.test.ts: minor units formatted in a household's currency and locale, and typed amounts read back.

import { describe, expect, it } from "vitest";
import { amountFieldText, formatMoney, minorDigits, readAmount } from "./money";

const GB = { currency: "GBP", locale: "en-GB" };
const DE = { currency: "EUR", locale: "de-DE" };
const US = { currency: "USD", locale: "en-US" };
const JP = { currency: "JPY", locale: "en-US" };

describe("BUD-2: minorDigits", () => {
  it("takes each currency's own minor unit", () => {
    expect(minorDigits("EUR")).toBe(2);
    expect(minorDigits("JPY")).toBe(0);
    expect(minorDigits("BHD")).toBe(3);
  });
});

describe("BUD-2: formatMoney", () => {
  it("writes minor units as the household writes money", () => {
    expect(formatMoney(123_450n, GB)).toBe("£1,234.50");
    expect(formatMoney(123_450n, DE)).toBe("1.234,50 €");
    expect(formatMoney(1235n, JP)).toBe("¥1,235");
    expect(formatMoney(-5n, US)).toBe("-$0.05");
  });

  it("formats amounts too large for a float's cents exactly", () => {
    // 2^53 + 1 cents, which a number would round.
    expect(formatMoney(9_007_199_254_740_993n, US)).toBe("$90,071,992,547,409.93");
  });

  it("signs a difference both ways, and rounds to whole units on request", () => {
    expect(formatMoney(1200n, US, { signDisplay: "exceptZero" })).toBe("+$12.00");
    expect(formatMoney(-350n, US, { signDisplay: "exceptZero" })).toBe("-$3.50");
    expect(formatMoney(0n, US, { signDisplay: "exceptZero" })).toBe("$0.00");
    expect(formatMoney(123_450n, US, { whole: true })).toBe("$1,235");
  });
});

describe("BUD-2: amountFieldText and readAmount", () => {
  it("shows an amount for editing that reads back to itself", () => {
    expect(amountFieldText(123_450n, DE)).toBe("1234,50");
    expect(amountFieldText(-4250n, GB)).toBe("-42.50");
    expect(amountFieldText(1235n, JP)).toBe("1235");
    for (const [minor, money] of [
      [123_450n, DE],
      [-4250n, GB],
      [1235n, JP],
    ] as const) {
      expect(readAmount(amountFieldText(minor, money), money)).toEqual({
        ok: true,
        minor,
        expression: null,
      });
    }
  });

  it("keeps arithmetic as typed, and a plain number without it", () => {
    expect(readAmount(" 12.93+100/12 ", GB)).toEqual({
      ok: true,
      minor: 2126n,
      expression: "12.93+100/12",
    });
    expect(readAmount("1.234,50", DE)).toEqual({ ok: true, minor: 123_450n, expression: null });
    expect(readAmount("1,234.5", GB)).toEqual({ ok: true, minor: 123_450n, expression: null });
  });

  it("says why an amount didn't read", () => {
    expect(readAmount("", GB)).toEqual({ ok: false, failure: "empty" });
    expect(readAmount("twelve", GB)).toEqual({ ok: false, failure: "invalid" });
    expect(readAmount("5/0", GB)).toEqual({ ok: false, failure: "divide_by_zero" });
  });
});
