// spend-row.tsx: quick add's row on a budget page: the row as typed, and Enter sending it as a queued transaction,
// a new merchant added first while online.

// BUD-9 (#1831): a Month row's quick add, which starts with that row's category.
"use client";

import { newUuidv7, type BudgetMerchant, type Temporal } from "@app/shared";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";
import { QuickSpendRow } from "@/components/budget/quick-spend-row";
import {
  resolveTyped,
  spendRequest,
  startSpend,
  type SpendDraft,
} from "@/components/budget/spend-draft";
import { useBudgetMoney } from "@/lib/budget-money";
import { useOffline } from "@/lib/connectivity";
import { useBudgetWrites } from "@/lib/offline-writes-budget";
import { useBudgetCategories, useBudgetMerchants, useHousehold, useMembers } from "@/lib/queries";
import { useNow } from "@/lib/use-now";
import { reportEvent } from "@/lib/reports";
import { budgetEntryEvent } from "@/lib/report-events";
import { useBillWords } from "./bill-words";
import { useMerchantWrites } from "./budget-writes";
import { readRecentMerchants, rememberMerchant } from "./recent-merchants";

/**
 * Quick add's row, sending what it adds (BUD-9): a queued `POST /budget/entries`, offline too, and online a new
 * merchant's `POST /budget/merchants` first. After an add the row starts again on the same day. Add spins until the
 * server has the transaction, or until it's queued offline (#2089).
 *
 * @param props - Where it adds.
 * @param props.month - The month shown, whose day it starts on.
 * @param props.meId - The signed-in adult, who pays.
 * @param props.startCategoryId - The category it starts with: a Month row's own, or none.
 * @param props.keepCategory - True under a category's transactions: a merchant chosen keeps the starting category.
 */
export function SpendRow({
  month,
  meId,
  startCategoryId = "",
  keepCategory = false,
}: {
  readonly month: Temporal.PlainYearMonth;
  readonly meId: string;
  readonly startCategoryId?: string;
  readonly keepCategory?: boolean;
}) {
  const t = useTranslations("app.budget.quickAdd");
  const words = useBillWords();
  const locale = useLocale();
  const money = useBudgetMoney();
  const household = useHousehold();
  const offline = useOffline();
  const categories = (useBudgetCategories(true).data ?? []).filter(
    (category) => !category.archived,
  );
  const merchants = useBudgetMerchants(true).data ?? [];
  const adults = useMembers().data ?? [];
  const writes = useBudgetWrites();
  const merchantWrites = useMerchantWrites();
  const day = useEntryDay(month).toString();
  const start = () => startSpend(day, newUuidv7(), startCategoryId, keepCategory);
  const [draft, setDraft] = useState(start);
  const [recent, setRecent] = useState(readRecentMerchants);
  const [error, setError] = useState<string | null>(null);
  const kindOf = (id: string) => categories.find((category) => category.id === id)?.kind;
  const merchant = merchants.find((candidate) => candidate.id === draft.merchantId);

  const reset = () => {
    setDraft({ ...start(), date: draft.date });
    setError(null);
  };

  const submit = async (typed: SpendDraft) => {
    // Still adding the last one's new merchant: sent again now, it would add the transaction twice.
    if (merchantWrites.add.isPending) return;
    const resolved = resolveTyped(typed, merchants, money, () => newUuidv7());
    const request = spendRequest(resolved, {
      id: newUuidv7(),
      payerId: meId,
      merchants,
      kindOf,
      money,
      online: !offline,
    });
    setDraft(resolved);
    if ("problem" in request) {
      setError(words.problem(request.problem));
      return;
    }
    let { entry } = request;
    if (request.merchant !== null) {
      try {
        const made = await merchantWrites.add.mutateAsync(request.merchant);
        entry = { ...entry, merchantId: made.id };
      } catch {
        setError(t("merchantFailed", { name: request.merchant.name }));
        return;
      }
    }
    if (entry.merchantId != null) setRecent(rememberMerchant(entry.merchantId));
    // Queued: it shows at once, and goes when the connection allows (DSP-8).
    reportEvent(budgetEntryEvent("quick-add", entry));
    writes.create(entry, meId).catch(() => {
      toast(t("failed"));
    });
    reset();
  };

  return (
    <QuickSpendRow
      draft={draft}
      onChange={(next) => {
        setDraft(next);
        setError(null);
      }}
      onSubmit={(next) => {
        void submit(next);
      }}
      merchants={merchants}
      recent={recent}
      online={!offline}
      categories={categories}
      money={money}
      weekStart={household.data?.weekStart ?? 1}
      locale={locale}
      newKey={() => newUuidv7()}
      words={{
        amount: t("amount"),
        amountPlaceholder: t("amountPlaceholder"),
        date: t("date"),
        pickDate: t("pickDate"),
        memo: t("memo"),
        add: t("add"),
        merchant: words.merchant,
        parts: words.parts,
      }}
      splitLine={splitLine(merchant, draft, kindOf, adults, locale, t)}
      sending={writes.pending}
      waiting={merchantWrites.add.isPending}
      error={error}
    />
  );
}

/**
 * The adult's own split for the merchant in a line, while some part is spending.
 *
 * @param merchant - The merchant chosen, or undefined.
 * @param draft - The row.
 * @param kindOf - A category's kind.
 * @param members - The household's members, for names.
 * @param locale - The household's locale.
 * @param t - Quick add's words.
 * @returns The line, or null for no split.
 */
function splitLine(
  merchant: BudgetMerchant | undefined,
  draft: SpendDraft,
  kindOf: (id: string) => string | undefined,
  members: readonly { readonly id: string; readonly name: string }[],
  locale: string,
  t: ReturnType<typeof useTranslations<"app.budget.quickAdd">>,
): string | null {
  const split = merchant?.split ?? null;
  if (merchant === undefined || split === null) return null;
  if (!draft.parts.some((part) => kindOf(part.categoryId) === "expense")) return null;
  const nameOf = (id: string) => members.find((member) => member.id === id)?.name ?? "";
  if (split.mode === "equal") {
    const names = new Intl.ListFormat(locale, { type: "conjunction" }).format(
      split.others.map((other) => nameOf(other.memberId)),
    );
    return t("splitEqually", { merchant: merchant.name, names });
  }
  return t("splitPercent", {
    merchant: merchant.name,
    parts: split.others
      .map((other) => `${nameOf(other.memberId)} ${String(other.percent ?? 0)}%`)
      .join(", "),
  });
}

/**
 * The day a transaction added from a month's page goes on: today in this month, else the month's first day.
 *
 * @param month - The month shown.
 * @returns The day, on the household's clock.
 */
export function useEntryDay(month: Temporal.PlainYearMonth): Temporal.PlainDate {
  const household = useHousehold();
  const today = useNow(household.data?.timezone ?? "UTC").toPlainDate();
  return today.toPlainYearMonth().equals(month) ? today : month.toPlainDate({ day: 1 });
}
