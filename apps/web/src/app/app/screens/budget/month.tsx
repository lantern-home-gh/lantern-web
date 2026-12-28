// month.tsx: the budget's Month page: At a glance with the balances owed, the insights, planned against actual as a
// chart, and the Income and Expenses tables, as a budget spreadsheet's month tab shows them, edited for that month.
"use client";

import {
  formatMoney,
  leftOutOfCharts,
  newUuidv7,
  Temporal,
  type BudgetCategory,
  type BudgetIcon,
  type BudgetMonth,
  type BudgetPlanRow,
} from "@app/shared";
import { ChevronRightIcon } from "lucide-react";
import dynamic from "next/dynamic";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { LoadingRows } from "@/components/loading-skeletons";
import { CategoryIcon } from "@/components/budget/category-icon";
import { AmountInput } from "@/components/budget/amount-input";
import { UsedBar } from "@/components/budget/used-bar";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { useBudgetMoney } from "@/lib/budget-money";
import { useCollapse } from "@/lib/collapse";
import { useBudgetMonthView } from "@/lib/offline-budget";
import { useBudgetWrites } from "@/lib/offline-writes-budget";
import { useBudgetCategories, useBudgetPlan } from "@/lib/queries";
import { cn } from "@/lib/utils";
import { BalancesLine } from "./balances";
import { useSetPlan } from "./budget-writes";
import { CategoryEntries } from "./category-entries";
import { useEntryDay } from "./spend-row";

/** The Month page's chart, with recharts, in a chunk of its own loaded with the page. */
const MonthCharts = dynamic(async () => import("./charts").then((module) => module.MonthCharts), {
  ssr: false,
});
/** A month's category row, as the figures give it. */
type Row = BudgetMonth["categories"][number];

/**
 * The Month page (BUD-6): the month's figures, read only for a budget shared with one and for the Household view.
 *
 * @param props - Which month of which budget.
 * @param props.budgetId - A budget's id, or `household`.
 * @param props.month - The month.
 * @param props.editable - True on one's own budget, where the planned amounts edit in place.
 * @param props.meId - The signed-in adult, who adds transactions on their own budget.
 * @param props.ownerId - Whose budget it is, for the waiting writes' overlay; null for the Household view.
 * @param props.onSetup - Opens Setup, which the page offers on one's own budget while nothing is planned (#1724).
 */
export function MonthPage({
  budgetId,
  month,
  editable,
  meId,
  ownerId,
  onSetup,
}: {
  readonly budgetId: string;
  readonly month: Temporal.PlainYearMonth;
  readonly editable: boolean;
  readonly meId: string | null;
  readonly ownerId: string | null;
  readonly onSetup: () => void;
}) {
  const t = useTranslations("app.budget.month");
  const locale = useLocale();
  const money = useBudgetMoney();
  const figures = useBudgetMonthView(budgetId, ownerId, month);
  const categories = useBudgetCategories(true);
  const plan = useBudgetPlan(budgetId, month, editable);
  const setPlan = useSetPlan();
  const percent = new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 0 });
  const rate = new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 1 });
  const amount = (minor: number, signed = false) =>
    formatMoney(BigInt(minor), money, signed ? { signDisplay: "exceptZero" } : {});
  const byId = new Map((categories.data ?? []).map((category) => [category.id, category]));
  const nameOf = (id: string) => labelOf(byId.get(id));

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
  const savings = data.savingsRate;
  // Nothing planned yet: every month starts from Setup, which is easy to miss among the tabs on a phone (#1724).
  const unplanned = editable && data.categories.every((row) => row.planned === 0);
  return (
    <div className="flex flex-col gap-6">
      {unplanned && (
        <div
          role="note"
          className="flex flex-col items-start gap-2 rounded-card border border-border bg-surface p-4"
        >
          <p className="text-body">{t("unplanned")}</p>
          <Button variant="outline" size="sm" onClick={onSetup}>
            {t("openSetup")}
          </Button>
        </div>
      )}
      <section aria-labelledby="budget-glance" className="flex flex-col gap-3">
        <h2 id="budget-glance" className="text-body font-extrabold">
          {t("glance")}
        </h2>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <Glance
            title={t("income")}
            actual={amount(data.income.actual)}
            planned={t("planned", { amount: amount(data.income.planned) })}
            difference={data.income.difference}
            differenceText={amount(data.income.difference, true)}
          />
          <Glance
            title={t("expenses")}
            actual={amount(data.expenses.actual)}
            planned={t("planned", { amount: amount(data.expenses.planned) })}
            // Spending less than planned is the good way round, so its difference reads planned less actual.
            difference={-data.expenses.difference}
            differenceText={amount(-data.expenses.difference, true)}
          />
          <Glance
            title={t("leftOver")}
            actual={amount(data.leftOver.actual)}
            planned={t("planned", { amount: amount(data.leftOver.planned) })}
            difference={data.leftOver.difference}
            differenceText={amount(data.leftOver.difference, true)}
          />
          <Glance
            title={t("savingsRate")}
            actual={savings.actual === null ? "–" : rate.format(savings.actual)}
            planned={t("planned", {
              amount: savings.planned === null ? "–" : rate.format(savings.planned),
            })}
            difference={
              savings.actual === null || savings.planned === null
                ? 0
                : savings.actual - savings.planned
            }
            differenceText={
              savings.actual === null || savings.planned === null
                ? ""
                : t("points", {
                    points: new Intl.NumberFormat(locale, {
                      maximumFractionDigits: 1,
                      signDisplay: "exceptZero",
                    }).format((savings.actual - savings.planned) * 100),
                  })
            }
          />
        </div>
        {/* Balances are the signed-in adult's own, so they show under their own budget alone (BUD-5). */}
        {editable && <BalancesLine />}
      </section>
      <section aria-labelledby="budget-insights" className="flex flex-col gap-2">
        <h2 id="budget-insights" className="text-body font-extrabold">
          {t("insights")}
        </h2>
        <ul className="flex list-disc flex-col gap-1 rounded-card border border-border bg-surface p-4 ps-9 text-body">
          <li>
            {data.insights.overBudget.length === 0
              ? t("noneOver")
              : t("overBudget", {
                  names: new Intl.ListFormat(locale).format(data.insights.overBudget.map(nameOf)),
                })}
          </li>
          {data.insights.biggestExpense !== null && (
            <li>
              {t("biggest", {
                name: nameOf(data.insights.biggestExpense),
                amount: amount(
                  data.categories.find((row) => row.categoryId === data.insights.biggestExpense)
                    ?.actual ?? 0,
                ),
              })}
            </li>
          )}
          <li>
            {data.insights.leftToSpend >= 0
              ? t("leftToSpend", { amount: amount(data.insights.leftToSpend) })
              : t("overSpent", { amount: amount(-data.insights.leftToSpend) })}
          </li>
        </ul>
      </section>
      <MonthCharts data={data} nameOf={nameOf} leftOut={leftOutOfCharts(categories.data ?? [])} />
      {(["income", "expense"] as const).map((kind) => (
        <section key={kind} className="flex flex-col gap-2">
          <h2 className="text-body font-extrabold">
            {kind === "income" ? t("income") : t("expenses")}
          </h2>
          {editable && kind === "income" && (
            <p className="text-caption text-text-muted">{t("editHint")}</p>
          )}
          {/* On a phone each row is a small grid of its own rather than a table to scroll sideways (#1719); the roles
              keep it a table for screen readers, which drop a table's semantics when its display changes. A card, as
              each section is, so the tables stand off the page (#1854); not shadcn's Card, whose overflow would cut
              off the merchant list of a quick add opened in a row. */}
          <div className="rounded-card border border-border bg-surface px-4 py-1 sm:overflow-x-auto">
            <table role="table" className="w-full text-body max-sm:block sm:min-w-[40rem]">
              <thead className="text-left text-caption text-text-muted max-sm:hidden">
                <tr role="row">
                  <th role="columnheader" className="py-2 pe-3 font-semibold">
                    {t("category")}
                  </th>
                  <th role="columnheader" className="px-3 py-2 text-right font-semibold">
                    {t("plannedHeader")}
                  </th>
                  <th role="columnheader" className="px-3 py-2 text-right font-semibold">
                    {t("actual")}
                  </th>
                  <th role="columnheader" className="px-3 py-2 text-right font-semibold">
                    {kind === "income" ? t("difference") : t("remaining")}
                  </th>
                  <th role="columnheader" className="px-3 py-2 font-semibold">
                    {kind === "income" ? t("ofPlan") : t("used")}
                  </th>
                  <th role="columnheader" className="ps-3 py-2 font-semibold">
                    {t("status")}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border max-sm:block">
                {data.categories
                  .filter((row) => row.kind === kind)
                  .map((row) => (
                    <CategoryRow
                      key={row.categoryId}
                      budgetId={budgetId}
                      ownerId={ownerId}
                      meId={meId}
                      month={month}
                      row={row}
                      name={nameOf(row.categoryId)}
                      icon={byId.get(row.categoryId)?.icon ?? null}
                      plan={plan.data?.plans.find((line) => line.categoryId === row.categoryId)}
                      editable={editable}
                      amount={amount}
                      percent={(ratio) => percent.format(ratio)}
                      onPlan={(value) => {
                        setPlan.mutate({
                          budgetId,
                          categoryId: row.categoryId,
                          body: {
                            amount: value === null ? null : Number(value.minor),
                            expression: value?.expression ?? null,
                            month: month.toString(),
                          },
                        });
                      }}
                    />
                  ))}
              </tbody>
            </table>
          </div>
        </section>
      ))}
    </div>
  );
}

/**
 * One of At a glance's four figures: the actual, the plan under it, and the difference, + meaning good.
 *
 * @param props - The figure.
 * @param props.title - Its name.
 * @param props.actual - The actual, formatted.
 * @param props.planned - The plan in words.
 * @param props.difference - The difference, its sign the good way round.
 * @param props.differenceText - The difference, formatted with its sign.
 */
function Glance({
  title,
  actual,
  planned,
  difference,
  differenceText,
}: {
  readonly title: string;
  readonly actual: string;
  readonly planned: string;
  readonly difference: number;
  readonly differenceText: string;
}) {
  return (
    <Card>
      <CardContent className="flex flex-col gap-1">
        <span className="text-caption font-semibold text-text-muted">{title}</span>
        <span className="text-title tabular-nums">{actual}</span>
        <span className="text-caption text-text-muted tabular-nums">{planned}</span>
        <span
          className={cn(
            "text-caption font-semibold tabular-nums",
            difference < 0 ? "text-member-coral-ink" : "text-member-mint-ink",
          )}
        >
          {differenceText}
        </span>
      </CardContent>
    </Card>
  );
}

/**
 * A category's row: its plan (in place on one's own budget), actual, difference, share used, and status. Its name opens
 * the category's transactions under it, and on one's own budget an empty Actual takes an amount, adding a transaction.
 *
 * @param props - The row.
 * @param props.budgetId - The budget shown.
 * @param props.ownerId - Whose budget it is.
 * @param props.meId - The signed-in adult, who pays what's added.
 * @param props.month - The month.
 * @param props.row - Its figures.
 * @param props.name - The category's name.
 * @param props.icon - The category's icon, or null for the default tag.
 * @param props.plan - Its plan this month, for the arithmetic behind the amount.
 * @param props.editable - True to edit the plan in place.
 * @param props.amount - Formats an amount, signed or not.
 * @param props.percent - Formats a ratio as a percentage.
 * @param props.onPlan - Saves this month's plan; null clears it back to every month's.
 */
function CategoryRow({
  budgetId,
  ownerId,
  meId,
  month,
  row,
  name,
  icon,
  plan,
  editable,
  amount,
  percent,
  onPlan,
}: {
  readonly budgetId: string;
  readonly ownerId: string | null;
  readonly meId: string | null;
  readonly month: Temporal.PlainYearMonth;
  readonly row: Row;
  readonly name: string;
  readonly icon: BudgetIcon | null;
  readonly plan: BudgetPlanRow | undefined;
  readonly editable: boolean;
  readonly amount: (minor: number, signed?: boolean) => string;
  readonly percent: (ratio: number) => string;
  readonly onPlan: Parameters<typeof AmountInput>[0]["onCommit"];
}) {
  const t = useTranslations("app.budget.month");
  const money = useBudgetMoney();
  const over = row.status === "over";
  // The arithmetic behind the amount shown: the month's own, else every month's.
  const expression = (plan?.month ?? plan?.everyMonth)?.expression ?? null;
  const [open, setOpen] = useState(false);
  // The panel stays mounted through its close, so it eases shut as it eased open (#1912).
  const phase = useCollapse(open);
  const writes = useBudgetWrites();
  const day = useEntryDay(month);
  return (
    <>
      <tr
        role="row"
        className="max-sm:grid max-sm:grid-cols-3 max-sm:gap-x-3 max-sm:gap-y-2 max-sm:py-3"
      >
        <th
          role="rowheader"
          scope="row"
          className="py-2 pe-3 text-left font-semibold max-sm:col-span-3 max-sm:p-0"
        >
          <button
            type="button"
            aria-expanded={open}
            className="flex items-center gap-1 text-left hover:underline"
            onClick={() => {
              setOpen(!open);
            }}
          >
            <ChevronRightIcon
              aria-hidden
              className={cn("size-4 shrink-0 transition-transform", open && "rotate-90")}
            />
            <CategoryIcon icon={icon} />
            {name}
          </button>
        </th>
        <td
          // eslint-disable-next-line jsx-a11y-x/no-interactive-element-to-noninteractive-role -- keeps it a table cell for screen readers once a phone's layout changes its display (#1719)
          role="cell"
          data-label={t("plannedHeader")}
          className="px-3 py-2 text-right tabular-nums max-sm:p-0 max-sm:text-left max-sm:before:block max-sm:before:text-caption max-sm:before:font-semibold max-sm:before:text-text-muted max-sm:before:content-[attr(data-label)]"
        >
          {editable ? (
            <AmountInput
              label={t("plannedFor", { name })}
              minor={BigInt(row.planned)}
              expression={expression}
              money={money}
              onCommit={onPlan}
              className="ms-auto"
            />
          ) : (
            amount(row.planned)
          )}
        </td>
        <td
          // eslint-disable-next-line jsx-a11y-x/no-interactive-element-to-noninteractive-role -- keeps it a table cell for screen readers once a phone's layout changes its display (#1719)
          role="cell"
          data-label={t("actual")}
          className="px-3 py-2 text-right tabular-nums max-sm:p-0 max-sm:text-left max-sm:before:block max-sm:before:text-caption max-sm:before:font-semibold max-sm:before:text-text-muted max-sm:before:content-[attr(data-label)]"
        >
          {editable && row.actual === 0 ? (
            // An empty Actual on one's own budget takes an amount, as a spreadsheet's cell would: one transaction.
            <AmountInput
              label={t("actualFor", { name })}
              minor={null}
              expression={null}
              money={money}
              onCommit={(value) => {
                if (value === null || value.minor === 0n || meId === null) return;
                void writes.create(
                  {
                    id: newUuidv7(),
                    date: day.toString(),
                    amount: Number(value.minor),
                    payee: null,
                    note: null,
                    categoryId: row.categoryId,
                  },
                  meId,
                );
              }}
              className="ms-auto"
            />
          ) : (
            amount(row.actual)
          )}
        </td>
        <td
          // eslint-disable-next-line jsx-a11y-x/no-interactive-element-to-noninteractive-role -- keeps it a table cell for screen readers once a phone's layout changes its display (#1719)
          role="cell"
          data-label={row.kind === "income" ? t("difference") : t("remaining")}
          className={cn(
            "px-3 py-2 text-right tabular-nums max-sm:p-0 max-sm:text-left max-sm:before:block max-sm:before:text-caption max-sm:before:font-semibold max-sm:before:text-text-muted max-sm:before:content-[attr(data-label)]",
            row.difference < 0 && "text-member-coral-ink",
          )}
        >
          {amount(row.difference, true)}
        </td>
        <td
          // eslint-disable-next-line jsx-a11y-x/no-interactive-element-to-noninteractive-role -- keeps it a table cell for screen readers once a phone's layout changes its display (#1719)
          role="cell"
          className="px-3 py-2 max-sm:col-span-2 max-sm:self-center max-sm:p-0"
        >
          <UsedBar
            ratio={row.ratio}
            over={over}
            label={t(row.kind === "income" ? "ofPlanFor" : "usedFor", { name })}
            percent={row.ratio === null ? "" : percent(row.ratio)}
          />
        </td>
        <td
          // eslint-disable-next-line jsx-a11y-x/no-interactive-element-to-noninteractive-role -- keeps it a table cell for screen readers once a phone's layout changes its display (#1719)
          role="cell"
          className={cn(
            "ps-3 py-2 max-sm:self-center max-sm:p-0 max-sm:text-right",
            over ? "font-semibold text-member-coral-ink" : "text-text",
          )}
        >
          {t(`statuses.${row.status}`)}
        </td>
      </tr>
      {phase !== "closed" && (
        <tr role="row" className="max-sm:block">
          <td
            // eslint-disable-next-line jsx-a11y-x/no-interactive-element-to-noninteractive-role -- keeps it a table cell for screen readers once a phone's layout changes its display (#1719)
            role="cell"
            colSpan={6}
            className="max-sm:block"
          >
            {/* A row can't ease its own height, so the content does: grid rows from 0fr to 1fr, with a fade, on the
                motion tokens. Closing, it's inert, so nothing in it is focused or read while it goes. */}
            <div
              inert={phase === "closing"}
              className={cn(
                "grid transition-[grid-template-rows,opacity] duration-(--motion-slow) ease-(--motion-ease)",
                phase === "open" ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0",
              )}
            >
              <div className="min-h-0 overflow-hidden">
                <CategoryEntries
                  budgetId={budgetId}
                  ownerId={ownerId}
                  meId={meId}
                  month={month}
                  categoryId={row.categoryId}
                  name={name}
                  editable={editable}
                />
              </div>
            </div>
          </td>
        </tr>
      )}
    </>
  );
}

/**
 * A category's name as a row shows it; its icon is drawn beside it (#1721).
 *
 * @param category - The category, or undefined while the list loads.
 * @returns The label.
 */
function labelOf(category: BudgetCategory | undefined): string {
  if (category === undefined) return "";
  return category.name;
}
