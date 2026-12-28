// tie-line.tsx: a tied transaction's lines under its row or in its editor: what each tie is to, and for its payer an
// Untie per tie.

// BUD-10 (#1893, #1992). "Paid back £217.00 by Kelly Parker" on the expense, "Pays back Tres Amigos" on the income, a
// line per tie in the order tied (docs/decisions/1990-paid-back-several.md). Untie is a queued write, so it works
// offline, and names what it unties; it unties that pair alone.
"use client";

import { formatMoney, type BudgetEntry } from "@app/shared";
import { useTranslations } from "next-intl";
import { useRef } from "react";
import { useBudgetMoney } from "@/lib/budget-money";
import { useBudgetWrites } from "@/lib/offline-writes-budget";
import { cn } from "@/lib/utils";
import { tieWords } from "./paid-back";

/**
 * The ties' words, formatted.
 *
 * @returns A function from a transaction to its lines, each with the other side's id, in the order tied.
 */
export function useTieText(): (
  entry: BudgetEntry,
) => { readonly entryId: string; readonly text: string }[] {
  const t = useTranslations("app.budget.tie");
  const money = useBudgetMoney();
  return (entry) =>
    tieWords(entry).map((words) => {
      const payee = words.payee ?? t("noPayee");
      const amount = formatMoney(BigInt(words.amount), money);
      return {
        entryId: words.tie.entryId,
        text:
          words.key === "paidBackBy"
            ? t("paidBackBy", { amount, payee })
            : words.key === "paysBackAmount"
              ? t("paysBackAmount", { amount, payee })
              : t("paysBack", { payee }),
      };
    });
}

/**
 * The lines, when the transaction is tied.
 *
 * @param props - The lines.
 * @param props.entry - The transaction.
 * @param props.editable - Whether the signed-in adult paid it, and so may untie it.
 * @param props.onUntied - Where the focus goes once a tie is untied, given the other side's id; the row's own button
 *   by default.
 * @param props.className - Where they sit, such as their indent.
 */
export function TieLine({
  entry,
  editable,
  onUntied,
  className,
}: {
  readonly entry: BudgetEntry;
  readonly editable: boolean;
  readonly onUntied?: (entryId: string) => void;
  readonly className?: string;
}) {
  const t = useTranslations("app.budget.tie");
  const writes = useBudgetWrites();
  const lines = useTieText()(entry);
  const boxRef = useRef<HTMLDivElement>(null);
  if (lines.length === 0) return null;
  return (
    <div ref={boxRef} className={cn("flex flex-col", className)}>
      {lines.map(({ entryId, text }) => (
        <p
          key={entryId}
          className="flex flex-wrap items-baseline gap-x-2 text-caption text-text-muted"
        >
          <span>{text}</span>
          {editable && (
            <button
              type="button"
              aria-label={t("untieLabel", { what: text })}
              className="rounded-sm font-semibold text-text underline-offset-2 hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
              onClick={() => {
                // The row's own button, once these lines go; the queue's notice says if the server refuses it.
                const row = boxRef.current?.closest<HTMLElement>('[role="row"], li');
                void writes.untie(entry.id, entryId).catch(() => undefined);
                if (onUntied === undefined) {
                  requestAnimationFrame(() => {
                    row?.querySelector<HTMLElement>("[data-row-open], button")?.focus();
                  });
                } else onUntied(entryId);
              }}
            >
              {t("untie")}
            </button>
          )}
        </p>
      ))}
    </div>
  );
}
