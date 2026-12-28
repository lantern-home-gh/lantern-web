// charts.tsx: the Month and Year pages' charts, from the figures those pages read, loaded only on the budget's pages.
"use client";

// Imported by month.tsx and year.tsx through `next/dynamic`, so recharts comes in its own chunk when a budget page
// opens and never with the rest of the app.

import {
  formatMoney,
  sankeyFlows,
  splitForChart,
  type BudgetMonth,
  type BudgetYear,
  type CategoryTop,
  type FlowNode,
  type Temporal,
} from "@app/shared";
import { useLocale, useTranslations } from "next-intl";
import {
  barHeight,
  BudgetSankey,
  foldSlices,
  IncomeExpensesChart,
  PlannedActualChart,
  RunningLeftOverChart,
  SpendingDonut,
} from "@/components/budget/budget-charts";
import { leftOutSentence, withLeftOut } from "@/components/budget/chart-left-out";
import { SegmentedControl } from "@/components/segmented-control";
import { Card, CardContent } from "@/components/ui/card";
import { useBudgetMoney } from "@/lib/budget-money";
import { CHART_KINDS, useChartChoice, type ChartKind, type ChartPage } from "./chart-choice";

/**
 * Writes chart amounts in whole units of the household's currency.
 *
 * @returns The writer.
 */
function useWholeMoney() {
  const money = useBudgetMoney();
  return (minor: number) => formatMoney(BigInt(Math.round(minor)), money, { whole: true });
}

/**
 * A chart in a card under its heading.
 *
 * @param props - The card.
 * @param props.title - The heading.
 * @param props.className - Grid placement.
 * @param props.control - Beside the heading, such as the chart switch.
 * @param props.children - The chart.
 */
function ChartCard({
  title,
  className,
  control,
  children,
}: {
  readonly title: string;
  readonly className?: string;
  readonly control?: React.ReactNode;
  readonly children: React.ReactNode;
}) {
  return (
    <Card className={className}>
      <CardContent className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-body font-extrabold">{title}</h3>
          {control}
        </div>
        {children}
      </CardContent>
    </Card>
  );
}

/**
 * A category's largest transactions, for its Sankey node's tooltip (#1909): each one's payee, day (with the month on
 * the Year page), and what it counts in the category, then how many more.
 *
 * @param props - The list.
 * @param props.top - The category's largest transactions.
 * @param props.title - The category's name.
 * @param props.page - Which page, for how days are written.
 */
function TopList({
  top,
  title,
  page,
}: {
  readonly top: CategoryTop;
  readonly title: string;
  readonly page: ChartPage;
}) {
  const t = useTranslations("app.budget.charts");
  const locale = useLocale();
  const money = useBudgetMoney();
  return (
    <div className="flex flex-col gap-1.5">
      <p className="font-semibold">{t("topTitle", { name: title })}</p>
      <ol className="flex flex-col gap-1">
        {top.entries.map((entry) => (
          <li key={entry.entryId} className="flex items-baseline gap-2">
            <span className="w-14 shrink-0 text-text-muted">
              {entry.date.toLocaleString(
                locale,
                page === "month"
                  ? { weekday: "short", day: "numeric" }
                  : { day: "numeric", month: "short" },
              )}
            </span>
            <span className="min-w-0 flex-1 truncate">{entry.payee ?? t("noPayee")}</span>
            <span className="tabular-nums">{formatMoney(BigInt(entry.amount), money)}</span>
          </li>
        ))}
      </ol>
      {top.more > 0 && <p className="text-text-muted">{t("topMore", { count: top.more })}</p>}
    </div>
  );
}

/** A category's planned and actual for the period, as the bars draw it. */
interface PlanLine {
  readonly categoryId: string;
  readonly kind: "income" | "expense";
  readonly planned: number;
  readonly actual: number;
}

/**
 * The category chart (BUD-6): Bar, Pie, or Sankey, switched above it and remembered on the device for the page
 * (`useChartChoice`; docs/decisions/1904-chart-switch.md). Bar and Pie compare categories, so they leave out the
 * categories left out of the charts (#1820) and say so; Sankey counts every category, so its flows add up to the
 * income. Each is an image named by a summary, the page's tables holding its figures.
 *
 * @param props - The chart.
 * @param props.page - Which page, for its remembered choice and its words.
 * @param props.lines - Each category's planned and actual for the period, netted (BUD-10), in the page's order.
 * @param props.nameOf - A category's name by id.
 * @param props.leftOut - The categories left out of the charts (`leftOutOfCharts`).
 * @param props.top - Each category's largest transactions for the period, from the read (#1909), for the Sankey's
 *   tooltips; none from a server from before them.
 * @param props.className - Grid placement.
 */
function CategoryChart({
  page,
  lines,
  nameOf,
  leftOut,
  top,
  className,
}: {
  readonly page: ChartPage;
  readonly lines: readonly PlanLine[];
  readonly nameOf: (categoryId: string) => string;
  readonly leftOut: ReadonlySet<string>;
  readonly top: readonly CategoryTop[] | undefined;
  readonly className?: string;
}) {
  const t = useTranslations("app.budget.charts");
  const locale = useLocale();
  const money = useWholeMoney();
  const [kind, setKind] = useChartChoice(page);
  const spending = splitForChart(
    lines.filter((line) => line.kind === "expense" && (line.planned !== 0 || line.actual !== 0)),
    leftOut,
  );
  const flows = sankeyFlows(lines);
  if (spending.drawn.length === 0 && spending.leftOut.length === 0 && flows.nodes.length === 0) {
    return null;
  }
  const left = leftOutSentence(
    spending.leftOut.map((line) => nameOf(line.categoryId)),
    locale,
    (values) => t("leftOut", values),
  );
  const titles: Record<ChartKind, string> = {
    bar: page === "month" ? t("plannedActual") : t("yearPlanActual"),
    pie: t("whereItWent"),
    sankey: t("moneyFlows"),
  };
  const control = (
    <SegmentedControl
      size="sm"
      label={t("chartKind")}
      value={kind}
      onValueChange={setKind}
      options={CHART_KINDS.map((value) => ({ value, label: t(`kinds.${value}`) }))}
    />
  );
  const flowName = (node: FlowNode) =>
    "categoryId" in node ? nameOf(node.categoryId) : t(`flowNodes.${node.kind}`);
  const slices = foldSlices(
    spending.drawn.map((line) => ({ name: nameOf(line.categoryId), value: line.actual })),
    t("other"),
  );
  const nothing = (
    <p className="text-body text-text-muted">
      {spending.leftOut.length === 0
        ? t(page === "month" ? "noSpendingMonth" : "noSpending")
        : t("allLeftOut")}
    </p>
  );
  let chart: React.ReactNode;
  if (kind === "sankey") {
    chart =
      flows.nodes.length === 0 ? (
        <p className="text-body text-text-muted">{t("noFlows")}</p>
      ) : (
        <BudgetSankey
          flows={flows}
          nameOf={flowName}
          summary={t(
            flows.nodes.some((node) => node.kind === "shortfall")
              ? "flowsShortSummary"
              : "flowsSummary",
          )}
          money={money}
          tipOf={(node) => {
            const found =
              "categoryId" in node
                ? top?.find((one) => one.categoryId === node.categoryId)
                : undefined;
            return found === undefined ? null : (
              <TopList top={found} title={flowName(node)} page={page} />
            );
          }}
        />
      );
  } else if (kind === "pie") {
    chart =
      slices.length === 0 ? (
        nothing
      ) : (
        <SpendingDonut
          slices={slices}
          // As tall as the bars of the same categories would be, so switching never shrinks the chart (#1908).
          height={barHeight(spending.drawn.length)}
          otherName={t("other")}
          summary={withLeftOut(
            t(page === "month" ? "monthPieSummary" : "whereItWentSummary"),
            left,
          )}
          money={money}
        />
      );
  } else {
    chart =
      spending.drawn.length === 0 ? (
        nothing
      ) : (
        <PlannedActualChart
          rows={spending.drawn.map((line) => ({
            name: nameOf(line.categoryId),
            planned: line.planned,
            actual: line.actual,
          }))}
          words={{
            planned: t("planned"),
            actual: t("actual"),
            summary: withLeftOut(
              t(page === "month" ? "plannedActualSummary" : "yearPlanActualSummary"),
              left,
            ),
          }}
          money={money}
        />
      );
  }
  return (
    <ChartCard title={titles[kind]} className={className} control={control}>
      {chart}
      {kind !== "sankey" && left !== null && <p className="text-caption text-text-muted">{left}</p>}
    </ChartCard>
  );
}

/**
 * The Month page's chart (BUD-6): its categories as Bar (planned against actual), Pie (spending), or Sankey (the money's
 * flows), in the Income and Expenses tables' order, which hold the same figures.
 *
 * @param props - The month.
 * @param props.data - Its figures.
 * @param props.nameOf - A category's name by id.
 * @param props.leftOut - The categories left out of the charts (`leftOutOfCharts`).
 */
export function MonthCharts({
  data,
  nameOf,
  leftOut,
}: {
  readonly data: BudgetMonth;
  readonly nameOf: (categoryId: string) => string;
  readonly leftOut: ReadonlySet<string>;
}) {
  return (
    <CategoryChart
      page="month"
      lines={data.categories}
      nameOf={nameOf}
      leftOut={leftOut}
      top={data.top}
    />
  );
}

/**
 * The Year page's charts (BUD-6): income against expenses by month, then its categories as Bar (the annual plan
 * against the year's actuals), Pie (where the money went), or Sankey (the year's flows), then the running total left
 * over; the annual table under them holds the same figures. Only the category chart leaves out the categories left out
 * of the charts (#1820), and only as Bar or Pie; the totals' charts count every one, or income would look larger than
 * it is. Each takes the page's width, since the category chart's bars and flows need it.
 *
 * @param props - The year.
 * @param props.data - Its figures.
 * @param props.months - Its twelve months.
 * @param props.nameOf - A category's name by id.
 * @param props.leftOut - The categories left out of the charts (`leftOutOfCharts`).
 */
export function YearCharts({
  data,
  months,
  nameOf,
  leftOut,
}: {
  readonly data: BudgetYear;
  readonly months: readonly Temporal.PlainYearMonth[];
  readonly nameOf: (categoryId: string) => string;
  readonly leftOut: ReadonlySet<string>;
}) {
  const t = useTranslations("app.budget.charts");
  const locale = useLocale();
  const money = useWholeMoney();
  const sumOf = (kind: "income" | "expense", index: number) =>
    data.categories
      .filter((line) => line.kind === kind)
      .reduce((sum, line) => sum + (line.months[index] ?? 0), 0);
  const byMonth = months.map((month, index) => ({
    name: month.toPlainDate({ day: 1 }).toLocaleString(locale, { month: "short" }),
    income: sumOf("income", index),
    expenses: sumOf("expense", index),
  }));
  // The running total stops at the last month with anything in it, rather than running flat to December.
  const last = byMonth.findLastIndex((month) => month.income !== 0 || month.expenses !== 0);
  if (last === -1) return null;

  return (
    <div className="grid gap-3">
      <ChartCard title={t("incomeExpenses")}>
        <IncomeExpensesChart
          months={byMonth}
          words={{
            income: t("income"),
            expenses: t("expenses"),
            summary: t("incomeExpensesSummary"),
          }}
          money={money}
        />
      </ChartCard>
      <CategoryChart
        page="year"
        lines={data.categories.map((line) => ({
          categoryId: line.categoryId,
          kind: line.kind,
          planned: line.annualPlan,
          actual: line.total,
        }))}
        nameOf={nameOf}
        leftOut={leftOut}
        top={data.top}
      />
      <ChartCard title={t("runningLeftOver")}>
        <RunningLeftOverChart
          months={byMonth.map((month, index) => ({
            name: month.name,
            total: index <= last ? (data.runningLeftOver[index] ?? 0) : null,
          }))}
          words={{ total: t("runningLeftOver"), summary: t("runningLeftOverSummary") }}
          money={money}
        />
      </ChartCard>
    </div>
  );
}
