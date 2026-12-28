// figures.ts: a budget spreadsheet's figures, worked out from what's planned and what's spent per category: each
// category's difference, share used, and status; a month's totals, left over, savings rate, and insights; a year's grid.

// Pure, and in @app/shared, so the server's month and year reads and the browser's offline overlay give the same
// numbers (docs/decisions/1222-budget.md). Amounts are minor units as numbers, safe up to MAX_MINOR; ratios are
// fractions (0.5 is half), null where nothing was planned, so no screen divides by zero.

/** What one category planned and did in a month, in minor units. */
export interface CategoryLine {
  readonly categoryId: string;
  readonly kind: "income" | "expense";
  /** The month's own plan, else every month's; 0 with neither. */
  readonly planned: number;
  /** The shares filed under it that month, refunds taking off. */
  readonly actual: number;
}

/**
 * How a category stands: an expense is over budget or on track, an income below plan or on plan, as the spreadsheet's
 * status column says.
 */
export type CategoryStatus = "over" | "on_track" | "below" | "on_plan";

/** A category's month, as the spreadsheet's month tab shows it. */
export interface CategoryFigures extends CategoryLine {
  /** For an expense, what's left (planned less actual, below zero once over); for income, actual less planned. */
  readonly difference: number;
  /** Actual over planned: % used for an expense, % of plan for income; null with nothing planned. */
  readonly ratio: number | null;
  readonly status: CategoryStatus;
}

/** A total planned and actual, and actual less planned. */
export interface Totals {
  readonly planned: number;
  readonly actual: number;
  readonly difference: number;
}

/** A month's figures, as the spreadsheet's month tab and the dashboard's At a glance give them. */
export interface MonthFigures {
  readonly categories: CategoryFigures[];
  readonly income: Totals;
  readonly expenses: Totals;
  /** Income less expenses; its difference is actual less planned, so above zero is good. */
  readonly leftOver: Totals;
  /** Left over over income, planned and actual; null without income. */
  readonly savingsRate: { readonly planned: number | null; readonly actual: number | null };
  readonly insights: {
    /** The expense categories over budget, the furthest over first. */
    readonly overBudget: string[];
    /** The expense category with the most spent, or null with nothing spent. */
    readonly biggestExpense: string | null;
    /** Planned expenses less actual: what's still to spend, below zero once over. */
    readonly leftToSpend: number;
  };
}

/**
 * Works out a month's figures from its categories' lines (BUD-6).
 *
 * @param lines - Each category's planned and actual amounts; categories with neither may be left out.
 * @returns The month's figures, its categories in the order given.
 */
export function monthFigures(lines: readonly CategoryLine[]): MonthFigures {
  const categories = lines.map(categoryFigures);
  const income = totals(lines.filter((line) => line.kind === "income"));
  const expenses = totals(lines.filter((line) => line.kind === "expense"));
  const planned = income.planned - expenses.planned;
  const actual = income.actual - expenses.actual;
  const spending = categories.filter((line) => line.kind === "expense");
  const biggest = spending.reduce<CategoryFigures | null>(
    (most, line) => (line.actual > 0 && (most === null || line.actual > most.actual) ? line : most),
    null,
  );
  return {
    categories,
    income,
    expenses,
    leftOver: { planned, actual, difference: actual - planned },
    savingsRate: {
      planned: income.planned > 0 ? planned / income.planned : null,
      actual: income.actual > 0 ? actual / income.actual : null,
    },
    insights: {
      overBudget: spending
        .filter((line) => line.status === "over")
        .sort((a, b) => a.difference - b.difference)
        .map((line) => line.categoryId),
      biggestExpense: biggest?.categoryId ?? null,
      leftToSpend: expenses.planned - expenses.actual,
    },
  };
}

/** What one category planned and did in each month of a year, January first, in minor units. */
export interface YearLine {
  readonly categoryId: string;
  readonly kind: "income" | "expense";
  readonly planned: readonly number[];
  readonly actual: readonly number[];
}

/** A category's year, as the spreadsheet's annual tab shows it. */
export interface YearCategoryFigures {
  readonly categoryId: string;
  readonly kind: "income" | "expense";
  /** Its actual amount each month. */
  readonly months: number[];
  readonly total: number;
  /** The monthly average over the months it has any amount in, rounded to the minor unit; null with none. */
  readonly average: number | null;
  /** The year's plan: each month's plan added up. */
  readonly annualPlan: number;
  /** Total over the annual plan; null with nothing planned. */
  readonly ratio: number | null;
}

/** A year's figures, as the spreadsheet's annual tab and the dashboard's year figures give them. */
export interface YearFigures {
  readonly categories: YearCategoryFigures[];
  readonly income: { readonly total: number; readonly annualPlan: number };
  readonly expenses: { readonly total: number; readonly annualPlan: number };
  /** Income less expenses, each month. */
  readonly leftOverByMonth: number[];
  /** Left over added up month by month: where the year stands after each. */
  readonly runningLeftOver: number[];
  /** The year's left over over its income; null without income. */
  readonly savingsRate: number | null;
}

/**
 * Works out a year's figures from its categories' months (BUD-6).
 *
 * @param lines - Each category's planned and actual amounts by month, twelve of each.
 * @returns The year's figures, its categories in the order given.
 */
export function yearFigures(lines: readonly YearLine[]): YearFigures {
  const categories = lines.map((line) => {
    const total = sum(line.actual);
    const annualPlan = sum(line.planned);
    const withData = line.actual.filter((amount) => amount !== 0);
    return {
      categoryId: line.categoryId,
      kind: line.kind,
      months: [...line.actual],
      total,
      average: withData.length === 0 ? null : roundHalfAway(sum(withData) / withData.length),
      annualPlan,
      ratio: annualPlan === 0 ? null : total / annualPlan,
    };
  });
  const byKind = (kind: "income" | "expense") => categories.filter((line) => line.kind === kind);
  const monthTotal = (kind: "income" | "expense", month: number) =>
    sum(byKind(kind).map((line) => line.months[month] ?? 0));
  const leftOverByMonth = Array.from(
    { length: 12 },
    (_, month) => monthTotal("income", month) - monthTotal("expense", month),
  );
  const income = {
    total: sum(byKind("income").map((line) => line.total)),
    annualPlan: sum(byKind("income").map((line) => line.annualPlan)),
  };
  const expenses = {
    total: sum(byKind("expense").map((line) => line.total)),
    annualPlan: sum(byKind("expense").map((line) => line.annualPlan)),
  };
  const runningLeftOver: number[] = [];
  for (const amount of leftOverByMonth) {
    runningLeftOver.push((runningLeftOver.at(-1) ?? 0) + amount);
  }
  return {
    categories,
    income,
    expenses,
    leftOverByMonth,
    runningLeftOver,
    savingsRate: income.total > 0 ? (income.total - expenses.total) / income.total : null,
  };
}

/**
 * A category's month figures.
 *
 * @param line - Its planned and actual amounts.
 * @returns Its difference, ratio, and status.
 */
function categoryFigures(line: CategoryLine): CategoryFigures {
  const ratio = line.planned === 0 ? null : line.actual / line.planned;
  if (line.kind === "expense") {
    return {
      ...line,
      difference: line.planned - line.actual,
      ratio,
      status: line.actual > line.planned ? "over" : "on_track",
    };
  }
  return {
    ...line,
    difference: line.actual - line.planned,
    ratio,
    status: line.actual < line.planned ? "below" : "on_plan",
  };
}

/**
 * Lines' planned and actual amounts added up.
 *
 * @param lines - The lines.
 * @returns The totals, the difference actual less planned.
 */
function totals(lines: readonly CategoryLine[]): Totals {
  const planned = sum(lines.map((line) => line.planned));
  const actual = sum(lines.map((line) => line.actual));
  return { planned, actual, difference: actual - planned };
}

/**
 * Numbers added up.
 *
 * @param values - The numbers.
 * @returns Their sum, 0 for none.
 */
function sum(values: readonly number[]): number {
  return values.reduce((all, value) => all + value, 0);
}

/**
 * Rounds to a whole minor unit, half away from zero, as money is rounded.
 *
 * @param value - The amount.
 * @returns It rounded.
 */
function roundHalfAway(value: number): number {
  return Math.sign(value) * Math.round(Math.abs(value));
}
