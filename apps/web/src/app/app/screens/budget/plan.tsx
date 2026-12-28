// plan.tsx: the budget's Plan page, a budget spreadsheet's setup tab: each category's planned amount every month, the
// totals, the planned left over and savings rate, and on one's own budget who may see it, its repeats, and categories.
"use client";

import { formatMoney, type BudgetCategory, type BudgetPlanRow } from "@app/shared";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { LoadingRows } from "@/components/loading-skeletons";
import { CategoryIcon } from "@/components/budget/category-icon";
import { AmountInput } from "@/components/budget/amount-input";
import { Chip } from "@/components/chip";
import { Button } from "@/components/ui/button";
import { useBudgetMoney } from "@/lib/budget-money";
import {
  useBudgetCategories,
  useBudgetPlan,
  useBudgetYear,
  useBudgets,
  useHousehold,
  useMembers,
} from "@/lib/queries";
import { useNow } from "@/lib/use-now";
import { useSetPlan, useSetViewers } from "./budget-writes";
import { CategoryManager } from "./category-manager";
import { RepeatList } from "./repeat-list";

/**
 * The Plan page (BUD-2, BUD-6): read only for a budget shared with one.
 *
 * @param props - Which budget.
 * @param props.budgetId - The budget.
 * @param props.editable - True on one's own budget, where the amounts edit in place and its sharing is chosen.
 * @param props.meId - The signed-in adult.
 */
export function PlanPage({
  budgetId,
  editable,
  meId,
}: {
  readonly budgetId: string;
  readonly editable: boolean;
  readonly meId: string | null;
}) {
  const t = useTranslations("app.budget.plan");
  const locale = useLocale();
  const money = useBudgetMoney();
  const household = useHousehold();
  const today = useNow(household.data?.timezone ?? "UTC").toPlainDate();
  const plan = useBudgetPlan(budgetId, today.toPlainYearMonth(), true);
  const year = useBudgetYear(budgetId, today.year, true);
  const categories = (useBudgetCategories(true).data ?? []).filter(
    (category) => !category.archived,
  );
  const setPlan = useSetPlan();
  const [all, setAll] = useState(false);
  const everyMonth = (id: string): BudgetPlanRow["everyMonth"] =>
    plan.data?.plans.find((row) => row.categoryId === id)?.everyMonth ?? null;
  // A category planned for nothing and with nothing this year stays out of the way until Show all (BUD-2).
  const used = (id: string) =>
    (everyMonth(id)?.amount ?? 0) !== 0 ||
    (year.data?.categories.find((line) => line.categoryId === id)?.total ?? 0) !== 0;
  const hidden = categories.filter((category) => !used(category.id)).length;
  const total = (kind: BudgetCategory["kind"]) =>
    categories
      .filter((category) => category.kind === kind)
      .reduce((sum, category) => sum + (everyMonth(category.id)?.amount ?? 0), 0);
  const income = total("income");
  const leftOver = income - total("expense");
  const amount = (minor: number) => formatMoney(BigInt(minor), money);

  if (plan.data === undefined) {
    return plan.isPending ? (
      <LoadingRows label={t("loading")} rows={8} />
    ) : (
      <p role="status" className="text-body text-text-muted">
        {t("unavailable")}
      </p>
    );
  }
  return (
    <div className="flex flex-col gap-6">
      {editable && meId !== null && <WhoSees meId={meId} />}
      {editable && <p className="text-caption text-text-muted">{t("hint")}</p>}
      {(["income", "expense"] as const).map((kind) => (
        <section key={kind} className="flex flex-col gap-2">
          <h2 className="text-body font-extrabold">{t(kind)}</h2>
          <ul className="flex flex-col divide-y divide-border">
            {categories
              .filter((category) => category.kind === kind && (all || used(category.id)))
              .map((category) => {
                const part = everyMonth(category.id);
                const { name } = category;
                return (
                  <li key={category.id} className="flex items-center justify-between gap-3 py-2">
                    <span className="flex min-w-0 items-center gap-2 font-semibold">
                      <CategoryIcon icon={category.icon} />
                      {name}
                    </span>
                    <span className="flex flex-col items-end tabular-nums">
                      {editable ? (
                        <AmountInput
                          label={t("plannedFor", { name })}
                          minor={part === null ? null : BigInt(part.amount)}
                          expression={part?.expression ?? null}
                          money={money}
                          onCommit={(value) => {
                            setPlan.mutate({
                              budgetId,
                              categoryId: category.id,
                              body: {
                                amount: value === null ? null : Number(value.minor),
                                expression: value?.expression ?? null,
                                month: null,
                              },
                            });
                          }}
                        />
                      ) : (
                        <span>{amount(part?.amount ?? 0)}</span>
                      )}
                      {/* The arithmetic typed is the field's; the amount it comes to goes under it (BUD-2). */}
                      {part?.expression != null && (
                        <span className="text-caption text-text-muted">
                          {editable ? `= ${amount(part.amount)}` : part.expression}
                        </span>
                      )}
                    </span>
                  </li>
                );
              })}
          </ul>
          <p className="flex justify-between text-body font-semibold tabular-nums">
            <span>{t("total")}</span>
            <span>{amount(total(kind))}</span>
          </p>
        </section>
      ))}
      {hidden > 0 && (
        <Button
          type="button"
          variant="ghost"
          className="self-start"
          onClick={() => {
            setAll(!all);
          }}
        >
          {all ? t("hideUnused") : t("showAll", { count: hidden })}
        </Button>
      )}
      <section className="flex flex-col gap-1 text-body tabular-nums">
        <p className="flex justify-between font-semibold">
          <span>{t("leftOver")}</span>
          <span className={leftOver < 0 ? "text-member-coral-ink" : undefined}>
            {amount(leftOver)}
          </span>
        </p>
        <p className="flex justify-between">
          <span>{t("savingsRate")}</span>
          <span>
            {income > 0
              ? new Intl.NumberFormat(locale, {
                  style: "percent",
                  maximumFractionDigits: 1,
                }).format(leftOver / income)
              : "–"}
          </span>
        </p>
      </section>
      {editable && <RepeatList />}
      {editable && <CategoryManager />}
    </div>
  );
}

/**
 * Who can see one's budget (BUD-1): an adult chip for each of the household's other adults, saved as it changes.
 * Online only.
 *
 * @param props - The owner.
 * @param props.meId - The signed-in adult, whose budget it is.
 */
function WhoSees({ meId }: { readonly meId: string }) {
  const t = useTranslations("app.budget.plan");
  const own = useBudgets(true).data?.budgets.find((budget) => budget.mine);
  const adults = (useMembers().data ?? []).filter(
    (member) => member.id !== meId && (member.role === "adult" || member.role === "admin"),
  );
  const setViewers = useSetViewers();
  const [failed, setFailed] = useState(false);
  if (own === undefined || adults.length === 0) return null;
  return (
    <section className="flex flex-col gap-2">
      <h2 className="text-body font-extrabold">{t("whoSees")}</h2>
      <p className="text-caption text-text-muted">{t("whoSeesHint")}</p>
      <div className="flex flex-wrap gap-2">
        {adults.map((adult) => (
          <Chip
            key={adult.id}
            color={adult.color}
            pressed={own.viewerIds.includes(adult.id)}
            onPressedChange={(pressed) => {
              const memberIds = pressed
                ? [...own.viewerIds, adult.id]
                : own.viewerIds.filter((id) => id !== adult.id);
              setViewers.mutate(
                { memberIds },
                {
                  onError: () => {
                    setFailed(true);
                  },
                  onSuccess: () => {
                    setFailed(false);
                  },
                },
              );
            }}
          >
            {adult.name}
          </Chip>
        ))}
      </div>
      {failed && (
        <p role="alert" className="text-caption text-member-coral-ink">
          {t("whoSeesFailed")}
        </p>
      )}
    </section>
  );
}
