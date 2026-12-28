// category-entries.tsx: a Month row opened in place: its category's transactions that month as a striped table, each
// row opening the editor, and on one's own budget quick add in a card of its own under it, for that category.
"use client";

import { budgetShares, formatMoney, type BudgetEntry, type Temporal } from "@app/shared";
import { PencilIcon } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useId, useRef, useState } from "react";
import { ENTRY_CELL, ENTRY_HEADER_GROUP, ENTRY_ROW } from "@/components/budget/entry-columns";
import { useBudgetMoney } from "@/lib/budget-money";
import { cn } from "@/lib/utils";
import { useBudgetEntriesView } from "@/lib/offline-budget";
import { entryAction } from "./entry-action";
import { EntryEditor } from "./entry-editor";
import { MemoLine } from "./memo-line";
import { ShareDialog } from "./share-dialog";
import { SpendRow } from "./spend-row";
import { TieLine } from "./tie-line";
import { amountWords, wholeBeside } from "./whole-amount";

/**
 * A category's transactions in place (BUD-6), under its row at the row's full width, with no inset or card around them
 * (#1902): a table of Day, Merchant, Memo, and Amount, its rows striped (#1888), each with its share (a bill's part filed
 * here, BUD-9) and its memo, which one's own transactions change in place (#1833). Pressing a row opens what the
 * Transactions page would (`entryAction`): one's own payment the editor, one's share of someone else's Refile and Send
 * back, through one button per row whose press covers the row, the memo above it. Then, on one's own budget, quick add
 * in a card of its own under the table (#1902), in this category: a merchant chosen there names the transaction but keeps
 * its category, which the Category select and Split by category still change by hand (#1888). Narrow, each row folds onto two lines (entry-columns.ts).
 *
 * @param props - Which category of which month.
 * @param props.budgetId - The budget shown.
 * @param props.ownerId - Whose budget it is, for the waiting writes' overlay.
 * @param props.meId - The signed-in adult, who pays what's added.
 * @param props.month - The month.
 * @param props.categoryId - The category.
 * @param props.name - The category's name, naming the list and the quick add.
 * @param props.editable - True on one's own budget, which takes a quick add.
 */
export function CategoryEntries({
  budgetId,
  ownerId,
  meId,
  month,
  categoryId,
  name,
  editable,
}: {
  readonly budgetId: string;
  readonly ownerId: string | null;
  readonly meId: string | null;
  readonly month: Temporal.PlainYearMonth;
  readonly categoryId: string;
  readonly name: string;
  readonly editable: boolean;
}) {
  const t = useTranslations("app.budget.drilldown");
  const locale = useLocale();
  const money = useBudgetMoney();
  const read = useBudgetEntriesView([budgetId], ownerId, month, { q: "", category: categoryId });
  const [editing, setEditing] = useState<BudgetEntry | null>(null);
  const [sharing, setSharing] = useState<BudgetEntry | null>(null);
  const addId = useId();
  // The row pressed, and the list, for where the focus goes once a dialog closes: back to the row, or to the list when
  // a delete or Send back took the row away.
  const openerRef = useRef<HTMLElement | null>(null);
  const listRef = useRef<HTMLElement | null>(null);
  const afterDialog = () =>
    openerRef.current?.isConnected === true ? openerRef.current : (listRef.current ?? true);

  const empty = read.entries.length === 0;
  return (
    <div className="@container mb-3 flex flex-col gap-3">
      <div className="overflow-hidden rounded-card border border-border bg-surface">
        {empty ? (
          <p
            ref={(node) => {
              listRef.current = node;
            }}
            tabIndex={-1}
            className="px-3 py-2 text-caption text-text-muted outline-none"
          >
            {read.pending ? t("loading") : t("empty")}
          </p>
        ) : (
          <div
            ref={(node) => {
              listRef.current = node;
            }}
            role="table"
            tabIndex={-1}
            aria-label={t("list", { name })}
            className="outline-none"
          >
            <div role="rowgroup" className={ENTRY_HEADER_GROUP}>
              <div
                role="row"
                className={cn(
                  ENTRY_ROW,
                  "border-b border-border px-3 py-1.5 text-caption font-semibold text-text-muted",
                )}
              >
                <span role="columnheader" className={ENTRY_CELL.day}>
                  {t("columns.day")}
                </span>
                <span role="columnheader" className={ENTRY_CELL.merchant}>
                  {t("columns.merchant")}
                </span>
                <span role="columnheader" className={ENTRY_CELL.memo}>
                  {t("columns.memo")}
                </span>
                <span role="columnheader" className={ENTRY_CELL.amount}>
                  {t("columns.amount")}
                </span>
                <span role="columnheader" className={cn(ENTRY_CELL.control, "sr-only")}>
                  {t("columns.open")}
                </span>
              </div>
            </div>
            {/* Striped: every other row on the muted surface, which the text meets contrast on as on the plain one
                (docs/accessibility.md); the stripe only helps the eye along a row, and says nothing of its own. */}
            <div role="rowgroup">
              {read.entries.map((entry) => {
                const action = entryAction(entry, meId);
                // The part of a bill filed under this category, not the whole bill (BUD-9), and the budget's share of
                // a split (BUD-4): the whole beside it, smaller, where it differs.
                const part = budgetShares(entry)
                  .filter((share) => share.categoryId === categoryId)
                  .reduce((sum, share) => sum + share.amount, 0);
                const amount = formatMoney(BigInt(part), money);
                const whole = wholeBeside(BigInt(part), BigInt(entry.amount));
                const wholeText = whole === null ? null : formatMoney(whole, money);
                const amountRead = amountWords(amount, wholeText, (total) =>
                  t("ofTotal", { total }),
                );
                const payee = entry.payee ?? t("noPayee");
                return (
                  <div
                    key={entry.id}
                    role="row"
                    className={cn(
                      ENTRY_ROW,
                      // Hovered, the row takes the accent's tint, unlike either stripe, easing in and out (#1912).
                      "relative gap-y-0.5 px-3 py-2 text-body transition-colors duration-(--motion-fast) ease-(--motion-ease) even:bg-surface-muted has-[button[data-row-open]:hover]:bg-row-hover!",
                    )}
                  >
                    <span
                      role="cell"
                      className={cn(ENTRY_CELL.day, "text-caption text-text-muted")}
                    >
                      {entry.date.toLocaleString(locale, { day: "numeric", month: "short" })}
                    </span>
                    <span role="cell" className={cn(ENTRY_CELL.merchant, "truncate font-semibold")}>
                      {payee}
                    </span>
                    {/* Above the row's button, so its own press edits the memo in place (#1833). */}
                    <span role="cell" className={cn(ENTRY_CELL.memo, "relative z-10")}>
                      <MemoLine
                        entry={entry}
                        editable={editable && entry.paidByMemberId === meId}
                      />
                      {/* What it's tied to (BUD-10), with Untie for its payer; the amounts shown stay whole. */}
                      <TieLine entry={entry} editable={editable && entry.paidByMemberId === meId} />
                    </span>
                    <span
                      role="cell"
                      className={cn(ENTRY_CELL.amount, "flex flex-col items-end tabular-nums")}
                    >
                      <span className="font-semibold">{amount}</span>
                      {/* Muted with the ink token rather than faded, so it meets contrast on either stripe. */}
                      {wholeText !== null && (
                        <span className="text-caption text-text-muted">
                          {t("ofTotal", { total: wholeText })}
                        </span>
                      )}
                    </span>
                    <span role="cell" className={ENTRY_CELL.control}>
                      {action !== null && (
                        // Its press covers the whole row (after:inset-0), so the row opens where it's pressed, and it's
                        // the row's one stop for the keyboard.
                        <button
                          type="button"
                          data-row-open
                          aria-label={`${action === "edit" ? t("edit") : t("share")}: ${payee}, ${amountRead}`}
                          className="inline-flex size-8 items-center justify-center rounded-md text-text-muted outline-none after:absolute after:inset-0 after:content-[''] focus-visible:ring-2 focus-visible:ring-ring"
                          onClick={(event) => {
                            openerRef.current = event.currentTarget;
                            if (action === "edit") setEditing(entry);
                            else setSharing(entry);
                          }}
                        >
                          <PencilIcon aria-hidden className="size-4" />
                        </button>
                      )}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
      {editable && meId !== null && (
        // Quick add in a card of its own under the table, not a line of it (#1902).
        <section
          aria-labelledby={addId}
          className="flex flex-col gap-2 rounded-card border border-border bg-surface px-3 py-2"
        >
          <h3 id={addId} className="text-caption font-semibold text-text-muted">
            {t("addTo", { name })}
          </h3>
          <SpendRow month={month} meId={meId} startCategoryId={categoryId} keepCategory />
        </section>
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
            categoryId,
            payee: "",
            date: month.toPlainDate({ day: 1 }).toString(),
          }}
          meId={meId}
          finalFocus={afterDialog}
        />
      )}
      <ShareDialog
        entry={sharing}
        onClose={() => {
          setSharing(null);
        }}
        finalFocus={afterDialog}
      />
    </div>
  );
}
