// currency.test.ts: the budget's currency codes and the default a household's locale gives it.

import { describe, expect, it } from "vitest";
import { currencyCodeSchema, currencyForLocale, isCurrencyCode } from "./currency";

describe("BUD-2: currencyForLocale", () => {
  it("takes the locale's region's currency", () => {
    expect(currencyForLocale("en-GB")).toBe("GBP");
    expect(currencyForLocale("en-US")).toBe("USD");
    expect(currencyForLocale("pt-BR")).toBe("BRL");
    expect(currencyForLocale("ja-JP")).toBe("JPY");
    expect(currencyForLocale("de-CH")).toBe("CHF");
    expect(currencyForLocale("fr-SN")).toBe("XOF");
    expect(currencyForLocale("en-AU")).toBe("AUD");
  });

  it("knows the euro's newer members", () => {
    expect(currencyForLocale("hr-HR")).toBe("EUR");
    expect(currencyForLocale("bg-BG")).toBe("EUR");
  });

  it("takes the likely region when the locale names none", () => {
    expect(currencyForLocale("en")).toBe("USD");
    expect(currencyForLocale("de")).toBe("EUR");
    expect(currencyForLocale("ja")).toBe("JPY");
  });

  it("falls back to US dollars for a region it doesn't know or a tag it can't read", () => {
    // AQ, Antarctica, has no currency of its own.
    expect(currencyForLocale("en-AQ")).toBe("USD");
    expect(currencyForLocale("not a locale")).toBe("USD");
  });

  it("gives only codes Intl knows, for every region in its lists", () => {
    for (const region of ["AE", "CA", "IN", "MX", "NO", "PL", "SE", "ZA", "NZ", "DK"]) {
      expect(isCurrencyCode(currencyForLocale(`en-${region}`)), region).toBe(true);
    }
  });
});

describe("BUD-2: currencyCodeSchema", () => {
  it("accepts ISO 4217 codes and refuses anything else", () => {
    expect(currencyCodeSchema.safeParse("EUR").success).toBe(true);
    expect(currencyCodeSchema.safeParse("eur").success).toBe(false);
    expect(currencyCodeSchema.safeParse("EURO").success).toBe(false);
    expect(currencyCodeSchema.safeParse("ZZZ").success).toBe(false);
  });
});
