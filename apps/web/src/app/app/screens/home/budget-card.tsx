// budget-card.tsx: Home's This month card, the signed-in adult's own budget at a glance: what's left to spend, the
// categories over budget, what's owed between adults, when they last entered something, and spending against the pace.
"use client";

import {
  formatMoney,
  nettedShares,
  leftOutOfCharts,
  splitForChart,
  type BudgetCategory,
  type BudgetLastEntry,
  type BudgetMonth,
} from "@app/shared";
import dynamic from "next/dynamic";
import { useLocale, useTimeZone, useTranslations } from "next-intl";
import { leftOutSentence, withLeftOut } from "@/components/budget/chart-left-out";
import { DashboardCard } from "@/components/dashboard";
import { LoadingLines } from "@/components/loading-skeletons";
import { useCardRows } from "@/components/dashboard-grid";
import { useBudgetMoney } from "@/lib/budget-money";
import { useBudgetEntriesView, useBudgetMonthView } from "@/lib/offline-budget";
import type { EntryCreateVariables } from "@/lib/offline-writes-budget";
import { usePendingWrites } from "@/lib/offline-writes";
import { useBudgetCategories, useBudgets } from "@/lib/queries";
import { useNow } from "@/lib/use-now";
import { cn } from "@/lib/utils";
import { BalancesLine } from "../budget/balances";
import {
  enteredWhen,
  lastEntryOf,
  PACE_FROM_ROWS,
  PACE_MIN_REM,
  PACE_STACKED_REM,
  paceLine,
  paceSummary,
} from "./budget-glance";
import { cardPath } from "./cards";
import { useBoxRoom } from "./use-box-room";

// recharts comes in its own chunk, only for a Home that shows this card, as the budget pages load theirs.
const PaceChart = dynamic(
  async () => import("@/components/budget/budget-charts").then((module) => module.PaceChart),
  { ssr: false },
);

/**
 * This month (BUD-6, DASH-3), in the app only, for adults and admins while the budget is on (`shownCards`): its title
 * opens the budget's Month page.
 */
export function BudgetCard() {
  const cards = useTranslations("app.home.cards");
  const t = useTranslations("app.home.budget");
  const own = useBudgets(true).data?.budgets.find((budget) => budget.mine);
  return (
    <DashboardCard title={cards("budget")} href={cardPath("app", "budget")}>
      {own === undefined ? (
        <LoadingLines label={t("loading")} />
      ) : (
        <ThisMonth budgetId={own.id} ownerId={own.memberId} lastEntry={own.lastEntry} />
      )}
    </DashboardCard>
  );
}

/**
 * The card's figures, once the person's own budget is known: left to spend, the categories over budget, the
 * balances, and when they last entered something, with waiting writes folded in as on the Month page; then, where
 * there's room, the pace chart.
 *
 * @param props - The budget.
 * @param props.budgetId - The person's own budget.
 * @param props.ownerId - Its owner, the person.
 * @param props.lastEntry - The newest transaction they entered, as the server read it (#1821).
 */
function ThisMonth({
  budgetId,
  ownerId,
  lastEntry,
}: {
  readonly budgetId: string;
  readonly ownerId: string;
  readonly lastEntry: BudgetLastEntry | null | undefined;
}) {
  const t = useTranslations("app.home.budget");
  const locale = useLocale();
  const money = useBudgetMoney();
  const now = useNow(useTimeZone() ?? "UTC");
  const month = now.toPlainDate().toPlainYearMonth();
  const figures = useBudgetMonthView(budgetId, ownerId, month).data;
  const categories = useBudgetCategories(true).data ?? [];
  if (figures === undefined) {
    return <LoadingLines label={t("loading")} />;
  }
  const left = figures.insights.leftToSpend;
  const over = figures.insights.overBudget.map((id) =>
    nameOf(categories.find((category) => category.id === id)),
  );
  return (
    <div className="flex flex-col gap-2">
      <p className="flex items-baseline justify-between gap-3">
        <span className="text-body text-text-muted">{t("leftToSpend")}</span>
        <span
          className={cn(
            "text-title font-extrabold tabular-nums",
            left < 0 && "text-member-coral-ink",
          )}
        >
          {formatMoney(BigInt(left), money)}
        </span>
      </p>
      <p className={cn("text-body", over.length > 0 ? "text-member-coral-ink" : "text-text-muted")}>
        {over.length === 0
          ? t("noneOver")
          : t("over", { names: new Intl.ListFormat(locale).format(over) })}
      </p>
      <BalancesLine />
      <LastEntry server={lastEntry} ownerId={ownerId} />
      <Pace budgetId={budgetId} ownerId={ownerId} figures={figures} categories={categories} />
    </div>
  );
}

/**
 * When the person last entered something (#1821): "Last entry 3 days ago · Tesco", "No entries yet", or nothing while
 * unknown. An add still waiting to be sent counts as entered now.
 *
 * @param props - The entry.
 * @param props.server - As the server read it.
 * @param props.ownerId - The person, whose waiting adds count.
 */
function LastEntry({
  server,
  ownerId,
}: {
  readonly server: BudgetLastEntry | null | undefined;
  readonly ownerId: string;
}) {
  const t = useTranslations("app.home.budget");
  const locale = useLocale();
  const timeZone = useTimeZone() ?? "UTC";
  const now = useNow(timeZone);
  const waiting = usePendingWrites<EntryCreateVariables>("budget_entry")
    .filter((write) => write.key[2] === "create" && write.variables.payerId === ownerId)
    .map((write) => write.variables.body.payee ?? null);
  const last = lastEntryOf(server, waiting, now.toInstant());
  if (last === undefined) return null;
  if (last === null) return <p className="text-body text-text-muted">{t("noEntries")}</p>;
  const when = enteredWhen(last.enteredAt, now.toPlainDate(), timeZone, locale);
  return (
    <p className="text-body text-text-muted">
      {last.payee === null
        ? t("lastEntry", { when })
        : t("lastEntryAt", { when, payee: last.payee })}
    </p>
  );
}

/** The probe's sizes: a rem and a caption line, in screen pixels, so the room turns into the chart's CSS height. */
interface PaceProbe {
  readonly rem: number;
  readonly caption: number;
}

/**
 * Reads the pace chart's probe: its first child is 1rem tall, its second one caption line.
 *
 * @param probe - The probe.
 * @returns The sizes.
 */
function paceProbe(probe: HTMLElement): PaceProbe {
  const [rem, caption] = [...probe.children].map((child) => child.getBoundingClientRect().height);
  return { rem: rem ?? 16, caption: caption ?? 0 };
}

/**
 * This month's spending against the plan's pace (#1821): on Home's grid from {@link PACE_FROM_ROWS} rows, filling the
 * room under the lines above it (`useBoxRoom`) when that's at least {@link PACE_MIN_REM}; stacked, at a fixed height.
 * Categories left out of the charts (#1820) aren't counted, and a line under it says which; with every spending
 * category left out, it says so instead. Nothing shows for a month with neither a plan nor spending.
 *
 * @param props - The month.
 * @param props.budgetId - The person's own budget.
 * @param props.ownerId - The person.
 * @param props.figures - The month's figures, waiting writes folded in.
 * @param props.categories - The household's categories.
 */
function Pace({
  budgetId,
  ownerId,
  figures,
  categories,
}: {
  readonly budgetId: string;
  readonly ownerId: string;
  readonly figures: BudgetMonth;
  readonly categories: readonly BudgetCategory[];
}) {
  const t = useTranslations("app.home.budget");
  const charts = useTranslations("app.budget.charts");
  const locale = useLocale();
  const moneyOptions = useBudgetMoney();
  const today = useNow(useTimeZone() ?? "UTC").toPlainDate();
  const rows = useCardRows("budget");
  const { fitRef, probeRef, measured } = useBoxRoom(paceProbe);
  const { entries } = useBudgetEntriesView([budgetId], ownerId, today.toPlainYearMonth(), {
    q: "",
    category: "",
  });
  const leftOut = leftOutOfCharts(categories);
  const lines = splitForChart(
    figures.categories.filter(
      (line) => line.kind === "expense" && (line.planned !== 0 || line.actual !== 0),
    ),
    leftOut,
  );
  const drawn = new Set(lines.drawn.map((line) => line.categoryId));
  const planned = lines.drawn.reduce((sum, line) => sum + line.planned, 0);
  // Each part's share in its own category, so a bill across categories counts each where it belongs (#1828).
  const pace = paceLine(
    // Netted by ties (BUD-10), as the month's figures are.
    entries.flatMap((entry) =>
      nettedShares(entry).map((share) => ({
        date: entry.date,
        categoryId: share.categoryId,
        amount: share.amount,
      })),
    ),
    drawn,
    planned,
    today,
  );
  const leftOutWords = leftOutSentence(
    lines.leftOut.map((line) => nameOf(categories.find((each) => each.id === line.categoryId))),
    locale,
    (values) => charts("leftOut", values),
  );
  const whole = (minor: number) =>
    formatMoney(BigInt(Math.round(minor)), moneyOptions, { whole: true });
  // On the grid, the room under the lines less the caption, in rem; stacked, a fixed height.
  const height =
    measured === null
      ? PACE_STACKED_REM
      : rows < PACE_FROM_ROWS
        ? 0
        : (measured.room - (leftOutWords === null ? 0 : measured.probe.caption + 4)) /
          measured.probe.rem;
  const empty = lines.drawn.length === 0 && lines.leftOut.length === 0;
  const shown = !empty && height >= PACE_MIN_REM;
  return (
    <div ref={fitRef} className="relative">
      <div ref={probeRef} aria-hidden className="invisible absolute top-0 left-0 w-full">
        <div className="h-4" />
        <p className="text-caption">{leftOutWords ?? "."}</p>
      </div>
      {shown &&
        (lines.drawn.length === 0 ? (
          <p className="text-body text-text-muted">{charts("allLeftOut")}</p>
        ) : (
          <PaceChart
            points={pace.points}
            words={{
              spent: t("spent"),
              plan: t("plan"),
              summary: withLeftOut(
                paceSummary(pace, whole, (key, values) => t(key, values)),
                leftOutWords,
              ),
            }}
            money={whole}
            height={`${String(Math.floor(height * 4) / 4)}rem`}
          />
        ))}
      {shown && leftOutWords !== null && lines.drawn.length > 0 && (
        <p className="mt-1 text-caption text-text-muted">{leftOutWords}</p>
      )}
    </div>
  );
}

/**
 * A category's name with its emoji.
 *
 * @param category - The category, if known yet.
 * @returns The name, or empty while the categories load.
 */
function nameOf(category: BudgetCategory | undefined): string {
  return category === undefined ? "" : `${category.emoji ?? ""} ${category.name}`.trim();
}
