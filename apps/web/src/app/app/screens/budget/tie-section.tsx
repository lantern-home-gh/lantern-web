// tie-section.tsx: the transaction editor's Pays back… (an income) or Paid back by… (an expense): each tie with its
// Untie, and while more may be tied, the chooser of another among the adult's own transactions from any month.

// BUD-10 (#1893, #1992; docs/decisions/1990-paid-back-several.md). Only for a saved transaction the signed-in adult
// paid, as only they may tie it. Tying and untying are queued writes, so they work offline; the section keeps its own
// copy of the ties, since the editor's transaction is the one it opened with. The chooser shows while the shape allows
// another tie and something is left; otherwise a line says why. The candidates come from the server, a page of the
// nearest that the search narrows (#1900), so a budget of years never loads whole; offline, the search runs over the
// months this device has cached, and says so.
"use client";

import { entryTies, formatMoney, type BudgetEntry, type BudgetTieCandidate } from "@app/shared";
import { useQueryClient } from "@tanstack/react-query";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";
import { TieChooser } from "@/components/budget/tie-chooser";
import { useBudgetMoney } from "@/lib/budget-money";
import { tiedEntry, untiedEntry } from "@/lib/offline-budget";
import { useBudgetWrites } from "@/lib/offline-writes-budget";
import { useOffline } from "@/lib/connectivity";
import { useBudgetCategories, useBudgets, useTieCandidates } from "@/lib/queries";
import { kindOfEntry, oneOfSeveral, tieCandidates, tieLeftOf } from "./paid-back";
import { TieLine } from "./tie-line";

/** How long typing pauses before the search asks the server. */
const SEARCH_PAUSE_MS = 250;

/**
 * Every transaction of one's own budget this device has cached, from any month and any search, for the chooser
 * offline; repeats are dropped by the candidates' own filter.
 *
 * @param client - The query client.
 * @param ownId - One's own budget.
 * @returns The transactions.
 */
function cachedEntries(
  client: ReturnType<typeof useQueryClient>,
  ownId: string | undefined,
): BudgetEntry[] {
  if (ownId === undefined) return [];
  return client
    .getQueriesData<BudgetEntry[]>({ queryKey: ["budget_entry", ownId] })
    .flatMap(([, data]) => data ?? []);
}

/**
 * The section.
 *
 * @param props - The section.
 * @param props.entry - The saved transaction, which the signed-in adult paid.
 * @param props.meId - The signed-in adult.
 */
export function TieSection({
  entry,
  meId,
}: {
  readonly entry: BudgetEntry;
  readonly meId: string;
}) {
  const t = useTranslations("app.budget.tie");
  const locale = useLocale();
  const money = useBudgetMoney();
  const writes = useBudgetWrites();
  const categories = useBudgetCategories(true).data ?? [];
  const kindOf = (id: string) => categories.find((category) => category.id === id)?.kind;
  const ownId = useBudgets(true).data?.budgets.find((budget) => budget.memberId === meId)?.id;
  const client = useQueryClient();
  const offline = useOffline();
  const [shown, setShown] = useState(entry);
  const [query, setQuery] = useState("");
  // The search asks the server once typing pauses.
  const [asked, setAsked] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => {
      setAsked(query);
    }, SEARCH_PAUSE_MS);
    return () => {
      clearTimeout(timer);
    };
  }, [query]);
  const kind = kindOfEntry(entry, kindOf);
  const ties = entryTies(shown);
  // One of several another has takes no more ties; nor does one whose ties take all it brings.
  const blocked = oneOfSeveral(shown);
  const full = kind !== undefined && ties.length > 0 && tieLeftOf(shown, kind) <= 0;
  const canAdd = kind !== undefined && !blocked && !full;
  const served = useTieCandidates(entry.id, asked, canAdd && !offline);
  const searchRef = useRef<HTMLInputElement>(null);
  // Holds the ties' lines and the chooser, for the focus once a tie is made or undone.
  const boxRef = useRef<HTMLElement>(null);
  if (kind === undefined || entry.amount <= 0) return null;
  const title = kind === "income" ? t("paysBackTitle") : t("paidBackByTitle");
  // After an untie: the next Untie, else the search, else the section's heading.
  const focusAfterUntie = () => {
    requestAnimationFrame(() =>
      (
        boxRef.current?.querySelector<HTMLElement>("button") ??
        searchRef.current ??
        boxRef.current?.querySelector<HTMLElement>("h3")
      )?.focus(),
    );
  };
  const tiedLines = (
    <TieLine
      entry={shown}
      editable
      onUntied={(other) => {
        setShown(untiedEntry(shown, { id: shown.id, with: other }));
        focusAfterUntie();
      }}
    />
  );
  if (!canAdd) {
    const payee = ties[0]?.payee ?? t("noPayee");
    return (
      <section ref={boxRef} className="flex flex-col gap-1">
        <h3 tabIndex={-1} className="text-body font-semibold focus-visible:outline-none">
          {title}
        </h3>
        {tiedLines}
        <p className="text-caption text-text-muted">
          {blocked
            ? kind === "income"
              ? t("oneOfSeveralIncome", { payee })
              : t("oneOfSeveralExpense", { payee })
            : kind === "income"
              ? t("fullIncome")
              : t("fullExpense")}
        </p>
      </section>
    );
  }
  const other = kind === "income" ? "expense" : "income";
  const tiedTo = new Set(ties.map((tie) => tie.entryId));
  // Offline, or while the server can't answer, every month of one's own budget this device has cached.
  const cachedOnly = offline || (served.isError && served.data === undefined);
  const candidates: BudgetTieCandidate[] = (
    cachedOnly
      ? tieCandidates(shown, cachedEntries(client, ownId), meId, kindOf, query).map((one) => ({
          id: one.id,
          payee: one.payee,
          date: one.date,
          amount: one.amount,
          tieAmount: tieLeftOf(one, other),
          ties: entryTies(one).length,
        }))
      : (served.data ?? [])
  )
    // Until the server's next page: not one tied here a moment ago, and once tied, only untied ones.
    .filter(
      (candidate) =>
        !tiedTo.has(candidate.id) && (ties.length === 0 || (candidate.ties ?? 0) === 0),
    );
  const { year } = entry.date;
  return (
    <section ref={boxRef} className="flex flex-col gap-2">
      {ties.length > 0 && (
        <div className="flex flex-col gap-1">
          <h3 className="text-body font-semibold">{title}</h3>
          {tiedLines}
        </div>
      )}
      <TieChooser
        words={{
          title:
            ties.length === 0
              ? title
              : kind === "income"
                ? t("alsoPaysBackTitle")
                : t("alsoPaidBackByTitle"),
          search: t("search"),
          none: t("none"),
          note: cachedOnly ? t("offline") : undefined,
          choose: (choice) =>
            t("choose", { payee: choice.payee, when: choice.when, amount: choice.amount }),
        }}
        query={query}
        onQuery={setQuery}
        searchRef={searchRef}
        choices={candidates.map((candidate) => ({
          id: candidate.id,
          payee: candidate.payee ?? t("noPayee"),
          // Any month, so another year says which.
          when: candidate.date.toLocaleString(locale, {
            day: "numeric",
            month: "short",
            ...(candidate.date.year === year ? {} : { year: "numeric" }),
          }),
          amount: formatMoney(BigInt(candidate.amount), money),
        }))}
        onChoose={(id) => {
          const chosen = candidates.find((candidate) => candidate.id === id);
          if (chosen === undefined) return;
          // What each has left, as the server takes the newest tie last.
          const mine = {
            id: entry.id,
            payee: entry.payee,
            date: entry.date.toString(),
            amount: tieLeftOf(shown, kind),
            ties: ties.length,
          };
          const theirs = {
            id: chosen.id,
            payee: chosen.payee,
            date: chosen.date.toString(),
            amount: chosen.tieAmount,
            ties: chosen.ties ?? 0,
          };
          const tie =
            kind === "income"
              ? { income: mine, expense: theirs }
              : { income: theirs, expense: mine };
          void writes.tie(tie).catch(() => undefined);
          setShown(tiedEntry(shown, tie));
          setQuery("");
          // The chosen button goes: the search, while more may be tied, else the new tie's Untie.
          requestAnimationFrame(() =>
            (searchRef.current ?? boxRef.current?.querySelector<HTMLElement>("button"))?.focus(),
          );
        }}
      />
    </section>
  );
}
