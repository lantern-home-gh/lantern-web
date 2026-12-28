// transactions.tsx: the budget's Transactions page: a month's transactions, searched by payee or memo and filtered by
// category, who paid, and where they came from, each opening the editor for the one who paid; and the ways to add one.
"use client";

import {
  BUDGET_ENTRY_SOURCES,
  type BudgetEntry,
  type BudgetEntrySource,
  budgetShares,
  formatMoney,
  type Temporal,
} from "@app/shared";
import { useLocale, useTranslations } from "next-intl";
import { useDeferredValue, useState } from "react";
import { LoadingRows } from "@/components/loading-skeletons";
import { SelectField } from "@/components/select-field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useBudgetMoney } from "@/lib/budget-money";
import { useBudgetEntriesView } from "@/lib/offline-budget";
import { useBudgetCategories, useMembers } from "@/lib/queries";
import { wholeBeside } from "./whole-amount";
import { entryAction } from "./entry-action";
import { EntryEditor } from "./entry-editor";
import { ReceiptButton } from "./receipt";
import { useEntryDay } from "./spend-row";
import { MemoLine } from "./memo-line";
import { TieLine } from "./tie-line";
import { ShareDialog } from "./share-dialog";

/** The filters' value for every one. */
const ALL = "";

/**
 * The Transactions page (BUD-6): the month's transactions in the budget shown, or in each budget the Household view
 * adds up, each with its share there. Its toolbar adds one: Add a transaction opens the editor, for a split of one's
 * own or a repeat, Receipt… sends a receipt to the AI, and Import a statement opens Import (#2035).
 *
 * @param props - Which month of which budgets.
 * @param props.budgetIds - The budget shown, or the Household view's budgets.
 * @param props.month - The month.
 * @param props.meId - The signed-in adult, who adds transactions, changes the ones they paid, and refiles or sends back
 *   their share of others'.
 * @param props.ownerId - Whose budget it is, for the waiting writes' overlay; null for the Household view.
 * @param props.onImport - Opens Import, from the toolbar's button.
 */
export function TransactionsPage({
  budgetIds,
  month,
  meId,
  ownerId,
  onImport,
}: {
  readonly budgetIds: readonly string[];
  readonly month: Temporal.PlainYearMonth;
  readonly meId: string | null;
  readonly ownerId: string | null;
  /** Opens Import (BUD-7), which brings a bank statement into one's own budget. */
  readonly onImport: () => void;
}) {
  const t = useTranslations("app.budget.transactions");
  const locale = useLocale();
  const money = useBudgetMoney();
  const [search, setSearch] = useState("");
  // The server searches, so the words go to it only once typing settles.
  const q = useDeferredValue(search.trim());
  const [category, setCategory] = useState(ALL);
  const [person, setPerson] = useState(ALL);
  const [source, setSource] = useState<BudgetEntrySource | typeof ALL>(ALL);
  const [editing, setEditing] = useState<BudgetEntry | null>(null);
  const [sharing, setSharing] = useState<BudgetEntry | null>(null);
  const [adding, setAdding] = useState(false);
  const addDay = useEntryDay(month);
  const categories = useBudgetCategories(true).data ?? [];
  const members = useMembers().data ?? [];
  const read = useBudgetEntriesView(budgetIds, ownerId, month, { q, category });
  const shown = read.entries.filter(
    (entry) =>
      (person === ALL || entry.paidByMemberId === person) &&
      (source === ALL || entry.source === source),
  );
  const nameOf = (id: string) => members.find((member) => member.id === id)?.name ?? "";
  const categoryOf = (id: string) => {
    const found = categories.find((entry) => entry.id === id);
    return found === undefined ? "" : found.name;
  };
  const payers = [...new Set(read.entries.map((entry) => entry.paidByMemberId))];
  const day = (entry: BudgetEntry) =>
    entry.date.toLocaleString(locale, { day: "numeric", month: "short", weekday: "short" });

  return (
    <section className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end gap-3">
        <Input
          type="search"
          aria-label={t("search")}
          placeholder={t("search")}
          value={search}
          className="max-w-xs"
          onChange={(event) => {
            setSearch(event.target.value);
          }}
        />
        <SelectField
          label={t("category")}
          value={category}
          onValueChange={setCategory}
          options={[
            { value: ALL, label: t("all") },
            ...categories.map((entry) => ({ value: entry.id, label: categoryOf(entry.id) })),
          ]}
        />
        <SelectField
          label={t("paidBy")}
          value={person}
          onValueChange={setPerson}
          options={[
            { value: ALL, label: t("anyone") },
            ...payers.map((id) => ({ value: id, label: nameOf(id) })),
          ]}
        />
        <SelectField
          label={t("source")}
          value={source}
          onValueChange={setSource}
          options={[
            { value: ALL, label: t("all") },
            ...BUDGET_ENTRY_SOURCES.map((value) => ({ value, label: t(`sources.${value}`) })),
          ]}
        />
        <div className="ms-auto flex flex-wrap gap-2">
          {meId !== null && (
            <>
              <Button
                onClick={() => {
                  setAdding(true);
                }}
              >
                {t("add")}
              </Button>
              <ReceiptButton />
            </>
          )}
          <Button variant="outline" onClick={onImport}>
            {t("import")}
          </Button>
        </div>
      </div>
      {shown.length === 0 && read.pending ? (
        <LoadingRows label={t("loading")} rows={6} />
      ) : shown.length === 0 ? (
        <p role="status" className="text-body text-text-muted">
          {read.failed ? t("unavailable") : t("empty")}
        </p>
      ) : (
        <ul aria-label={t("list")} className="flex flex-col divide-y divide-border">
          {shown.map((entry) => {
            const mine = entry.paidByMemberId === meId;
            const action = entryAction(entry, meId);
            // A bill across categories is one row, its parts in its caption (BUD-9): "Groceries £160, Household £40".
            const shares = budgetShares(entry);
            // The whole beside the budget's share where it's split (BUD-4; whole-amount.ts).
            const whole = wholeBeside(BigInt(entry.share.amount), BigInt(entry.amount));
            const filed =
              shares.length > 1
                ? shares
                    .map(
                      (share) =>
                        `${categoryOf(share.categoryId)} ${formatMoney(BigInt(share.amount), money)}`,
                    )
                    .join(", ")
                : categoryOf(shares[0]?.categoryId ?? entry.share.categoryId);
            const body = (
              <>
                <span className="w-28 shrink-0 text-caption text-text-muted">{day(entry)}</span>
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate font-semibold">{entry.payee ?? t("noPayee")}</span>
                  <span className="truncate text-caption text-text-muted">
                    {[
                      filed,
                      mine ? null : t("paidByName", { name: nameOf(entry.paidByMemberId) }),
                      entry.source === "typed" ? null : t(`sources.${entry.source}`),
                    ]
                      .filter((part) => part !== null && part !== "")
                      .join(" · ")}
                  </span>
                </span>
                <span className="flex flex-col items-end tabular-nums">
                  <span className="font-semibold">
                    {formatMoney(BigInt(entry.share.amount), money)}
                  </span>
                  {whole !== null && (
                    <span className="text-caption text-text-muted">
                      {t("ofTotal", { total: formatMoney(whole, money) })}
                    </span>
                  )}
                </span>
              </>
            );
            return (
              <li key={`${entry.id}/${entry.share.id}`} className="flex flex-col pb-2">
                {/* One's own payment opens the editor; one's share of someone else's, its Refile and Send back. The
                    memo is its own line under the row, beside the row's button rather than in it (#1833). */}
                {action !== null ? (
                  <button
                    type="button"
                    className="flex w-full items-center gap-3 py-2 text-left text-body transition-colors duration-(--motion-fast) ease-(--motion-ease) hover:bg-row-hover"
                    onClick={() => {
                      if (action === "edit") setEditing(entry);
                      else setSharing(entry);
                    }}
                  >
                    {body}
                  </button>
                ) : (
                  <div className="flex items-center gap-3 py-2 text-body">{body}</div>
                )}
                {/* Under the payee: the day's column (7rem) and the gap (0.75rem) in. */}
                <MemoLine entry={entry} editable={mine} className="-mt-1 ps-[7.75rem] pe-24" />
                {/* What it's tied to (BUD-10), with Untie for its payer; the amount shown stays whole. */}
                <TieLine entry={entry} editable={mine} className="ps-[7.75rem] pe-24" />
              </li>
            );
          })}
        </ul>
      )}
      {meId !== null && (
        <EntryEditor
          open={editing !== null}
          onOpenChange={(open) => {
            if (!open) setEditing(null);
          }}
          entry={editing}
          draft={{
            amount: "",
            categoryId: "",
            payee: "",
            date: month.toPlainDate({ day: 1 }).toString(),
          }}
          meId={meId}
        />
      )}
      {meId !== null && (
        // A new transaction goes on today in this month, else the month's first day, as a Month row's quick add does.
        <EntryEditor
          open={adding}
          onOpenChange={setAdding}
          entry={null}
          draft={{ amount: "", categoryId: "", payee: "", date: addDay.toString() }}
          meId={meId}
        />
      )}
      <ShareDialog
        entry={sharing}
        onClose={() => {
          setSharing(null);
        }}
      />
    </section>
  );
}
