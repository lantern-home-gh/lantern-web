// address.test.ts: the budget's address read and written back: its page, whose budget, and the month or year.

import { Temporal } from "@app/shared";
import { describe, expect, it } from "vitest";
import { budgetHref, readBudgetAddress } from "./address";

describe("BUD-6: the budget's address", () => {
  it("reads the page from the path and the budget and period from the query", () => {
    expect(readBudgetAddress([], new URLSearchParams())).toEqual({
      page: "month",
      budget: null,
      month: null,
      year: null,
    });
    const year = readBudgetAddress(["year"], new URLSearchParams("budget=household&year=2031"));
    expect(year).toEqual({ page: "year", budget: "household", month: null, year: 2031 });
    const month = readBudgetAddress(["plan"], new URLSearchParams("month=2031-03"));
    expect(month.month?.toString()).toBe("2031-03");
  });

  it("falls back for a page, month, or year that doesn't read", () => {
    expect(readBudgetAddress(["nonsense"], new URLSearchParams("month=2031-13&year=31"))).toEqual({
      page: "month",
      budget: null,
      month: null,
      year: null,
    });
    // Month has no segment of its own: `/app/budget/month` reads as Month too.
    expect(readBudgetAddress(["month"], new URLSearchParams()).page).toBe("month");
  });

  it("BUD-7: reads and writes Import and Merchants, which have no tab", () => {
    expect(readBudgetAddress(["import"], new URLSearchParams()).page).toBe("import");
    expect(readBudgetAddress(["merchants"], new URLSearchParams()).page).toBe("merchants");
    // Payee rules became merchants (#1827), so their old address opens Merchants.
    expect(readBudgetAddress(["rules"], new URLSearchParams()).page).toBe("merchants");
    expect(budgetHref({ page: "import", budget: null, month: null, year: null })).toBe(
      "/app/budget/import",
    );
  });

  it("writes an address that reads back the same", () => {
    const address = {
      page: "transactions" as const,
      budget: "0190f3a0-0000-7000-8000-000000000001",
      month: Temporal.PlainYearMonth.from("2031-03"),
      year: null,
    };
    const href = budgetHref(address);
    expect(href).toBe(
      "/app/budget/transactions?budget=0190f3a0-0000-7000-8000-000000000001&month=2031-03",
    );
    const [path = "", query] = href.split("?");
    expect(readBudgetAddress(path.split("/").slice(3), new URLSearchParams(query))).toEqual(
      address,
    );
    expect(budgetHref({ page: "month", budget: null, month: null, year: null })).toBe(
      "/app/budget",
    );
  });
});
