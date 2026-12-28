// figures.test.ts: the budget's figures against a budget spreadsheet's formulas, on a made-up month and year in its
// shape: planned, actual, difference, % used, status, totals, left over, savings rate, insights, and the annual grid.

import { describe, expect, it } from "vitest";
import { monthFigures, yearFigures, type CategoryLine, type YearLine } from "./figures";

/** A month in the spreadsheet's shape, with made-up figures in pence. */
const MONTH: CategoryLine[] = [
  { categoryId: "salary", kind: "income", planned: 400_000, actual: 400_000 },
  { categoryId: "side", kind: "income", planned: 50_000, actual: 32_000 },
  { categoryId: "rent", kind: "expense", planned: 150_000, actual: 150_000 },
  { categoryId: "groceries", kind: "expense", planned: 60_000, actual: 64_550 },
  { categoryId: "dining", kind: "expense", planned: 20_000, actual: 12_500 },
  { categoryId: "utilities", kind: "expense", planned: 15_000, actual: 0 },
  // Spent with nothing planned: over budget, with no % to show.
  { categoryId: "gifts", kind: "expense", planned: 0, actual: 2_000 },
];

describe("BUD-6: monthFigures", () => {
  const figures = monthFigures(MONTH);

  it("gives each category the spreadsheet's difference, % used or % of plan, and status", () => {
    const byId = Object.fromEntries(figures.categories.map((line) => [line.categoryId, line]));
    // Expenses: what's left is planned less actual; % used is actual over planned.
    expect(byId.groceries).toMatchObject({ difference: -4_550, status: "over" });
    expect(byId.groceries?.ratio).toBeCloseTo(1.075_83, 5);
    expect(byId.rent).toMatchObject({ difference: 0, ratio: 1, status: "on_track" });
    expect(byId.utilities).toMatchObject({ difference: 15_000, ratio: 0, status: "on_track" });
    expect(byId.gifts).toMatchObject({ difference: -2_000, ratio: null, status: "over" });
    // Income: the difference is actual less planned; % of plan is actual over planned.
    expect(byId.side).toMatchObject({ difference: -18_000, ratio: 0.64, status: "below" });
    expect(byId.salary).toMatchObject({ difference: 0, ratio: 1, status: "on_plan" });
  });

  it("totals income and expenses, and gives left over and the savings rate, planned and actual", () => {
    expect(figures.income).toEqual({ planned: 450_000, actual: 432_000, difference: -18_000 });
    expect(figures.expenses).toEqual({ planned: 245_000, actual: 229_050, difference: -15_950 });
    expect(figures.leftOver).toEqual({ planned: 205_000, actual: 202_950, difference: -2_050 });
    expect(figures.savingsRate.planned).toBeCloseTo(205_000 / 450_000, 10);
    expect(figures.savingsRate.actual).toBeCloseTo(202_950 / 432_000, 10);
  });

  it("gives the insights: categories over budget, furthest first, the biggest expense, and what's left to spend", () => {
    expect(figures.insights).toEqual({
      overBudget: ["groceries", "gifts"],
      biggestExpense: "rent",
      leftToSpend: 15_950,
    });
  });

  it("has no savings rate without income, and no biggest expense with nothing spent", () => {
    const empty = monthFigures([{ categoryId: "rent", kind: "expense", planned: 100, actual: 0 }]);
    expect(empty.savingsRate).toEqual({ planned: null, actual: null });
    expect(empty.insights.biggestExpense).toBeNull();
  });
});

/**
 * Twelve months of one amount.
 *
 * @param amount - The amount.
 * @returns The months.
 */
const every = (amount: number) => Array.from({ length: 12 }, () => amount);

/**
 * Twelve months with the first few given and the rest empty.
 *
 * @param amounts - The first months' amounts.
 * @returns The months.
 */
const first = (...amounts: number[]) => [...amounts, ...every(0)].slice(0, 12);

describe("BUD-6: yearFigures", () => {
  const lines: YearLine[] = [
    {
      categoryId: "salary",
      kind: "income",
      planned: every(400_000),
      actual: first(400_000, 400_000, 400_000),
    },
    {
      categoryId: "groceries",
      kind: "expense",
      planned: every(60_000),
      actual: first(64_550, 58_000, 61_000),
    },
    // Refunds only, which average below zero and round half away from it.
    { categoryId: "returns", kind: "expense", planned: every(0), actual: first(-3, -2) },
  ];
  const figures = yearFigures(lines);

  it("gives each category its total, its average over the months with data, its annual plan, and % of plan", () => {
    expect(figures.categories[0]).toMatchObject({
      total: 1_200_000,
      average: 400_000,
      annualPlan: 4_800_000,
      ratio: 0.25,
    });
    expect(figures.categories[1]).toMatchObject({
      total: 183_550,
      average: 61_183,
      annualPlan: 720_000,
    });
    expect(figures.categories[1]?.ratio).toBeCloseTo(183_550 / 720_000, 10);
    expect(figures.categories[2]).toMatchObject({
      total: -5,
      average: -3,
      annualPlan: 0,
      ratio: null,
    });
  });

  it("gives left over by month, its running total, and the year's savings rate", () => {
    expect(figures.leftOverByMonth.slice(0, 4)).toEqual([335_453, 342_002, 339_000, 0]);
    expect(figures.runningLeftOver.slice(0, 4)).toEqual([335_453, 677_455, 1_016_455, 1_016_455]);
    expect(figures.runningLeftOver.at(-1)).toBe(1_016_455);
    expect(figures.income).toEqual({ total: 1_200_000, annualPlan: 4_800_000 });
    expect(figures.expenses).toEqual({ total: 183_545, annualPlan: 720_000 });
    expect(figures.savingsRate).toBeCloseTo((1_200_000 - 183_545) / 1_200_000, 10);
  });
});
