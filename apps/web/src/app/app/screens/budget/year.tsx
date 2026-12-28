// year.tsx: the budget's Year page, a spreadsheet's annual tab: year to date against the year's plan, its charts,
// then each category's actuals by month with its total, average, annual plan, and % of plan, and left over by month.
"use client";

import { formatMoney, leftOutOfCharts, Temporal, type BudgetCategory } from "@app/shared";
import dynamic from "next/dynamic";
import { useLocale, useTranslations } from "next-intl";
import { LoadingRows } from "@/components/loading-skeletons";
import { CategoryIcon } from "@/components/budget/category-icon";
import { Card, CardContent } from "@/components/ui/card";
import { useBudgetMoney } from "@/lib/budget-money";
import { navigate } from "@/lib/navigation";
import { useBudgetCategories, useBudgetYear } from "@/lib/queries";
import { cn } from "@/lib/utils";
import { budgetHref } from "./address";

/** The Year page's charts, with recharts, in a chunk of their own loaded with the page. */
const YearCharts = dynamic(async () => import("./charts").then((module) => module.YearCharts), {
  ssr: false,
});
/**
 * The Year page (BUD-6): the year's figures for one budget or the Household view, read only; a month's cell opens that
 * month.
 *
 * @param props - Which year of which budget.
 * @param props.budgetId - A budget's id, or `household`.
 * @param props.budgetParam - The budget as the address names it, kept on the links to a month (null for one's own).
 * @param props.year - The year.
 */
export function YearPage({
  budgetId,
  budgetParam,
  year,
}: {
  readonly budgetId: string;
  readonly budgetParam: string | null;
  readonly year: number;
}) {
  const t = useTranslations("app.budget.year");
  const locale = useLocale();
  const money = useBudgetMoney();
  const figures = useBudgetYear(budgetId, year, true);
  const categories = useBudgetCategories(true).data ?? [];
  const amount = (minor: number) => formatMoney(BigInt(minor), money, { whole: true });
  const percent = new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 0 });
  const months = Array.from({ length: 12 }, (_, index) =>
    Temporal.PlainYearMonth.from({ year, month: index + 1 }),
  );
  const nameOf = (id: string) => labelOf(categories.find((category) => category.id === id));

  if (figures.data === undefined) {
    return figures.isPending ? (
      <LoadingRows label={t("loading")} rows={8} />
    ) : (
      <p role="status" className="text-body text-text-muted">
        {t("unavailable")}
      </p>
    );
  }
  const { data } = figures;
  // A month is tracked once anything is in it, as the spreadsheet counts months with data.
  const tracked = months.filter((_, index) =>
    data.categories.some((line) => (line.months[index] ?? 0) !== 0),
  ).length;
  const spending = data.categories.filter((line) => line.kind === "expense");
  const biggest = spending.reduce<(typeof spending)[number] | null>(
    (most, line) => (line.total > 0 && (most === null || line.total > most.total) ? line : most),
    null,
  );
  const leftOver = data.income.total - data.expenses.total;
  const plannedLeftOver = data.income.annualPlan - data.expenses.annualPlan;

  return (
    <div className="flex flex-col gap-6">
      <section aria-labelledby="budget-ytd" className="flex flex-col gap-3">
        <h2 id="budget-ytd" className="text-body font-extrabold">
          {t("toDate")}
        </h2>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <Tile
            title={t("income")}
            value={amount(data.income.total)}
            under={t("ofPlan", { plan: amount(data.income.annualPlan) })}
          />
          <Tile
            title={t("expenses")}
            value={amount(data.expenses.total)}
            under={t("ofPlan", { plan: amount(data.expenses.annualPlan) })}
          />
          <Tile
            title={t("leftOver")}
            value={amount(leftOver)}
            under={t("ofPlan", { plan: amount(plannedLeftOver) })}
            bad={leftOver < 0}
          />
          <Tile
            title={t("savingsRate")}
            value={data.savingsRate === null ? "–" : percent.format(data.savingsRate)}
            under={t("monthsTracked", { count: tracked })}
          />
        </div>
        <ul className="flex list-disc flex-col gap-1 ps-5 text-body">
          {biggest !== null && (
            <li>
              {t("biggest", { name: nameOf(biggest.categoryId), amount: amount(biggest.total) })}
            </li>
          )}
          {tracked > 0 && (
            <li>{t("average", { amount: amount(Math.round(data.expenses.total / tracked)) })}</li>
          )}
        </ul>
      </section>
      <YearCharts
        data={data}
        months={months}
        nameOf={nameOf}
        leftOut={leftOutOfCharts(categories)}
      />
      <div className="overflow-x-auto">
        <table className="w-full min-w-[72rem] text-caption tabular-nums">
          <thead className="text-text-muted">
            <tr>
              {/* The category column stays put while the months scroll past, as a spreadsheet's does (#1719). */}
              <th className="sticky left-0 z-10 bg-bg py-2 pe-3 text-left font-semibold">
                {t("category")}
              </th>
              {months.map((month) => (
                <th key={month.month} className="px-2 py-2 text-right font-semibold">
                  {month.toPlainDate({ day: 1 }).toLocaleString(locale, { month: "short" })}
                </th>
              ))}
              <th className="px-2 py-2 text-right font-semibold">{t("total")}</th>
              <th className="px-2 py-2 text-right font-semibold">{t("averageHeader")}</th>
              <th className="px-2 py-2 text-right font-semibold">{t("annualPlan")}</th>
              <th className="ps-2 py-2 text-right font-semibold">{t("ofPlanHeader")}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {data.categories.map((line) => (
              <tr key={line.categoryId}>
                <th
                  scope="row"
                  className="sticky left-0 z-10 bg-bg py-1.5 pe-3 text-left font-semibold"
                >
                  <span className="flex items-center gap-2">
                    <CategoryIcon
                      icon={
                        categories.find((category) => category.id === line.categoryId)?.icon ?? null
                      }
                    />
                    {nameOf(line.categoryId)}
                  </span>
                </th>
                {line.months.map((value, index) => (
                  <td key={months[index]?.month} className="px-1 py-1 text-right">
                    <button
                      type="button"
                      aria-label={t("openMonth", {
                        name: nameOf(line.categoryId),
                        month:
                          months[index]
                            ?.toPlainDate({ day: 1 })
                            .toLocaleString(locale, { month: "long" }) ?? "",
                      })}
                      className={cn(
                        "w-full rounded px-1 text-right hover:bg-surface-muted",
                        value === 0 && "text-text-muted",
                      )}
                      onClick={() => {
                        navigate(
                          budgetHref({
                            page: "month",
                            budget: budgetParam,
                            month: months[index] ?? null,
                            year: null,
                          }),
                        );
                      }}
                    >
                      {value === 0 ? "–" : amount(value)}
                    </button>
                  </td>
                ))}
                <td className="px-2 py-1.5 text-right font-semibold">{amount(line.total)}</td>
                <td className="px-2 py-1.5 text-right">
                  {line.average === null ? "–" : amount(line.average)}
                </td>
                <td className="px-2 py-1.5 text-right">{amount(line.annualPlan)}</td>
                <td
                  className={cn(
                    "ps-2 py-1.5 text-right",
                    line.kind === "expense" && (line.ratio ?? 0) > 1 && "text-member-coral-ink",
                  )}
                >
                  {line.ratio === null ? "–" : percent.format(line.ratio)}
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot className="border-t-2 border-border font-semibold">
            <tr>
              <th scope="row" className="sticky left-0 z-10 bg-bg py-1.5 pe-3 text-left">
                {t("leftOverByMonth")}
              </th>
              {data.leftOverByMonth.map((value, index) => (
                <td
                  key={months[index]?.month}
                  className={cn("px-2 py-1.5 text-right", value < 0 && "text-member-coral-ink")}
                >
                  {amount(value)}
                </td>
              ))}
              <td className="px-2 py-1.5 text-right">{amount(leftOver)}</td>
              <td colSpan={3} />
            </tr>
            <tr>
              <th scope="row" className="sticky left-0 z-10 bg-bg py-1.5 pe-3 text-left">
                {t("running")}
              </th>
              {data.runningLeftOver.map((value, index) => (
                <td
                  key={months[index]?.month}
                  className={cn("px-2 py-1.5 text-right", value < 0 && "text-member-coral-ink")}
                >
                  {amount(value)}
                </td>
              ))}
              <td colSpan={4} />
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  );
}

/**
 * One of year to date's figures.
 *
 * @param props - The figure.
 * @param props.title - Its name.
 * @param props.value - Its value, formatted.
 * @param props.under - The line under it.
 * @param props.bad - True to show the value in coral.
 */
function Tile({
  title,
  value,
  under,
  bad = false,
}: {
  readonly title: string;
  readonly value: string;
  readonly under: string;
  readonly bad?: boolean;
}) {
  return (
    <Card>
      <CardContent className="flex flex-col gap-1">
        <span className="text-caption font-semibold text-text-muted">{title}</span>
        <span className={cn("text-title tabular-nums", bad && "text-member-coral-ink")}>
          {value}
        </span>
        <span className="text-caption text-text-muted tabular-nums">{under}</span>
      </CardContent>
    </Card>
  );
}

/**
 * A category's name as the grid shows it; its icon is drawn beside it (#1721).
 *
 * @param category - The category, or undefined while the list loads.
 * @returns The label.
 */
function labelOf(category: BudgetCategory | undefined): string {
  return category?.name ?? "";
}
