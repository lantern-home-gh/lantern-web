// budget.tsx: the Budget section: whose budget and which month or year in its top bar, its pages as tabs, and the page
// asked for. Adults and admins, only while the budget is on; displays never show it.
"use client";

import type { MeResponse } from "@app/shared";
import { useLocale, useTranslations } from "next-intl";
import { useSearchParams } from "next/navigation";
import { PeriodPager } from "@/components/budget/period-pager";
import { SegmentedControl } from "@/components/segmented-control";
import { SelectField } from "@/components/select-field";
import { useDocumentTitle } from "@/lib/document-title";
import { navigate } from "@/lib/navigation";
import { useBudgets, useHousehold, useMembers } from "@/lib/queries";
import { useNow } from "@/lib/use-now";
import { usePlanOffers } from "@/lib/plan";
import { PlanOff } from "../plan-off";
import { BUDGET_PAGES, budgetHref, readBudgetAddress, type BudgetAddress } from "./address";
import { BalancesPage } from "./balances";
import { ImportPage } from "./import";
import { MerchantsPage } from "./merchants";
import { MonthPage } from "./month";
import { PlanPage } from "./plan";
import { YearPage } from "./year";
import { TransactionsPage } from "./transactions";

/** The picker's value for the Household view: one's own budget and those shared with one, added up (BUD-1). */
const HOUSEHOLD = "household";

/**
 * The Budget screen (BUD-6): the top bar picks whose budget (one's own, one shared with one, or the Household) and
 * pages by month, or by year on the Year page, all kept in the address.
 *
 * @param props - Who is signed in, and the path under the tab.
 * @param props.me - The signed-in person; adults and admins have a budget.
 * @param props.view - The path below `/app/budget`: the page.
 */
export function BudgetScreen({
  me,
  view,
}: {
  readonly me: MeResponse;
  readonly view: readonly string[];
}) {
  const t = useTranslations("app.budget");
  const locale = useLocale();
  const household = useHousehold();
  const role = me.member?.role;
  const allowed = role === "admin" || role === "adult";
  const on = household.data?.settings.budget === true;
  const planned = usePlanOffers("budget");
  const budgets = useBudgets(allowed && on && planned);
  const members = useMembers();
  const address = readBudgetAddress(view, useSearchParams());
  const today = useNow(household.data?.timezone ?? "UTC").toPlainDate();
  const month = address.month ?? today.toPlainYearMonth();
  const year = address.year ?? today.year;
  const own = budgets.data?.budgets.find((budget) => budget.mine);
  const whose = address.budget ?? own?.id ?? HOUSEHOLD;
  const pageName = t(`pages.${address.page}`);
  // Month is the section's own page, which the section's name already titles.
  useDocumentTitle(address.page === "month" ? undefined : pageName);

  const go = (next: Partial<BudgetAddress>) => {
    navigate(budgetHref({ ...address, ...next }));
  };
  const nameOf = (memberId: string) =>
    members.data?.find((member) => member.id === memberId)?.name ?? "";
  const yearly = address.page === "year";
  // Whose budget is shown, for the overlay of waiting writes; none for the Household view, which adds several up.
  const ownerOf = (id: string) =>
    budgets.data?.budgets.find((budget) => budget.id === id)?.memberId ?? null;

  if (!allowed) return <Notice title={t("title")} text={t("adultsOnly")} />;
  // Left out of the household's plan, which keeps its rows for Full (HOST-1).
  if (!planned) return <PlanOff feature="budget" />;
  // Off, nothing here works: the address was typed or kept from before (BUD-1).
  if (household.data !== undefined && !on) return <Notice title={t("title")} text={t("off")} />;
  // Import has a page of its own: it brings a statement into one's own budget, whichever is shown, for no one month.
  if (address.page === "import") {
    return (
      <ImportPage
        onBack={() => {
          go({ page: "transactions" });
        }}
        onMerchants={() => {
          go({ page: "merchants" });
        }}
      />
    );
  }
  if (address.page === "merchants") {
    return (
      <MerchantsPage
        onBack={() => {
          go({ page: "import" });
        }}
      />
    );
  }
  return (
    <section className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end gap-3">
        <h1 className="flex-1 text-title">{t("title")}</h1>
        <SelectField
          label={t("whose")}
          value={whose}
          onValueChange={(budget) => {
            go({ budget: budget === own?.id ? null : budget });
          }}
          options={[
            ...(budgets.data?.budgets ?? []).map((budget) => ({
              value: budget.id,
              label: budget.mine ? t("mine") : nameOf(budget.memberId),
            })),
            { value: HOUSEHOLD, label: t("household") },
          ]}
        />
        {/* Balances shows every month at once, so there's none to page to (#2097). */}
        {address.page !== "balances" && (
          <PeriodPager
            label={
              yearly
                ? String(year)
                : month
                    .toPlainDate({ day: 1 })
                    .toLocaleString(locale, { month: "long", year: "numeric" })
            }
            previousLabel={yearly ? t("previousYear") : t("previousMonth")}
            nextLabel={yearly ? t("nextYear") : t("nextMonth")}
            onPrevious={() => {
              go(yearly ? { year: year - 1 } : { month: month.subtract({ months: 1 }) });
            }}
            onNext={() => {
              go(yearly ? { year: year + 1 } : { month: month.add({ months: 1 }) });
            }}
          />
        )}
      </div>
      {/* On a phone the five tabs are wider than the screen: they scroll sideways in a strip of their own, to its
          edges, rather than squeezing (#1724). */}
      <div className="-mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0">
        <SegmentedControl
          label={t("pagesLabel")}
          value={address.page}
          onValueChange={(page) => {
            go({ page });
          }}
          options={BUDGET_PAGES.map((page) => ({ value: page, label: t(`pages.${page}`) }))}
          className="w-max"
        />
      </div>
      {budgets.data === undefined ? null : address.page === "month" ? (
        <MonthPage
          budgetId={whose}
          month={month}
          editable={whose === own?.id}
          meId={own?.memberId ?? null}
          ownerId={ownerOf(whose)}
          onSetup={() => {
            go({ page: "plan" });
          }}
        />
      ) : address.page === "transactions" ? (
        <TransactionsPage
          budgetIds={
            whose === HOUSEHOLD ? budgets.data.budgets.map((budget) => budget.id) : [whose]
          }
          month={month}
          meId={own?.memberId ?? null}
          ownerId={ownerOf(whose)}
          onImport={() => {
            go({ page: "import" });
          }}
        />
      ) : address.page === "plan" ? (
        whose === HOUSEHOLD ? (
          // Each adult plans their own; the Household view adds up what happened, not one plan.
          <p className="text-body text-text-muted">{t("plan.household")}</p>
        ) : (
          <PlanPage budgetId={whose} editable={whose === own?.id} meId={own?.memberId ?? null} />
        )
      ) : address.page === "year" ? (
        <YearPage budgetId={whose} budgetParam={address.budget} year={year} />
      ) : own === undefined ? null : (
        // The signed-in adult's own balances, whichever budget is chosen: only the two adults in one see it.
        <BalancesPage meId={own.memberId} />
      )}
    </section>
  );
}

/**
 * The screen's title with one line under it, for those it isn't for and while the budget is off.
 *
 * @param props - What it says.
 * @param props.title - The screen's title.
 * @param props.text - The line.
 */
function Notice({ title, text }: { readonly title: string; readonly text: string }) {
  return (
    <section className="flex flex-col gap-4">
      <h1 className="text-title">{title}</h1>
      <p className="text-body text-text-muted">{text}</p>
    </section>
  );
}
