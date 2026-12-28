// address.ts: where the budget is, read from and written to the address: its page in the path, and whose budget and
// which month or year in the query, so a reload or a shared link opens the same view.

import { Temporal } from "@app/shared";
import { appPath } from "../../router";

/** The budget's pages (SPEC Section 8.14): Month is the budget's own address, the others a segment under it. */
export const BUDGET_PAGES = ["month", "plan", "year", "transactions", "balances"] as const;

/**
 * The budget's pages: those on its tabs, and Import (BUD-7), opened from Transactions, and Merchants (BUD-9), opened
 * from Import, which have no tabs.
 */
export type BudgetPage = (typeof BUDGET_PAGES)[number] | "import" | "merchants";

/** The query parameter naming whose budget: a budget's id, or `household` for the Household view. */
export const BUDGET_PARAM = "budget";

/** The query parameter for the month a page shows, `YYYY-MM`. */
export const MONTH_PARAM = "month";

/** The query parameter for the year the Year page shows. */
export const YEAR_PARAM = "year";

/** Where the budget is: its page, whose budget (null for one's own), and the month and year asked for (null for now). */
export interface BudgetAddress {
  readonly page: BudgetPage;
  readonly budget: string | null;
  readonly month: Temporal.PlainYearMonth | null;
  readonly year: number | null;
}

/**
 * Reads the budget's address.
 *
 * @param view - The path's segments under `/app/budget`.
 * @param params - The query.
 * @returns The page (Month for anything unknown), and the budget, month, and year asked for, or null where the address
 *   names none or one that doesn't read.
 */
export function readBudgetAddress(view: readonly string[], params: URLSearchParams): BudgetAddress {
  const [segment] = view;
  // Payee rules became merchants (#1827), so their old address opens Merchants.
  const page =
    segment === "import" || segment === "merchants"
      ? segment
      : segment === "rules"
        ? "merchants"
        : BUDGET_PAGES.find((candidate) => candidate === segment && candidate !== "month");
  const year = Number(params.get(YEAR_PARAM));
  return {
    page: page ?? "month",
    budget: params.get(BUDGET_PARAM),
    month: readMonth(params.get(MONTH_PARAM)),
    year: Number.isInteger(year) && year >= 2000 && year <= 2200 ? year : null,
  };
}

/**
 * The address of a budget view.
 *
 * @param address - The page, and whose budget and which month or year; null ones are left out.
 * @returns The path and query, such as `/app/budget/year?budget=household&year=2031`.
 */
export function budgetHref(address: BudgetAddress): string {
  const path = address.page === "month" ? appPath("budget") : appPath("budget", address.page);
  const query = new URLSearchParams();
  if (address.budget !== null) query.set(BUDGET_PARAM, address.budget);
  if (address.month !== null) query.set(MONTH_PARAM, address.month.toString());
  if (address.year !== null) query.set(YEAR_PARAM, String(address.year));
  const text = query.toString();
  return text === "" ? path : `${path}?${text}`;
}

/**
 * Reads a month from the address.
 *
 * @param text - `YYYY-MM`, or nothing.
 * @returns The month, or null for none or one that isn't a month.
 */
function readMonth(text: string | null): Temporal.PlainYearMonth | null {
  if (text === null || !/^\d{4}-(?:0[1-9]|1[0-2])$/u.test(text)) return null;
  return Temporal.PlainYearMonth.from(text);
}
