// import-preview.tsx: the import's preview: each statement line ticked or not, filed under a category or its
// merchant's proportions, its merchant changeable, marked when imported before or already there; then Import.
"use client";

import {
  formatMoney,
  lineOccurrences,
  type BudgetCategory,
  type NewBudgetImportBody,
  type StatementLine,
  type StatementMapping,
} from "@app/shared";
import { useLocale, useTranslations } from "next-intl";
import { useCallback, useMemo, useState } from "react";
import { toast } from "sonner";
import { MerchantCombobox } from "@/components/budget/merchant-combobox";
import { proportionsText } from "@/components/budget/proportions-draft";
import { merchantOptions } from "@/components/budget/spend-draft";
import { FocusableButton } from "@/components/focusable-button";
import { SelectField } from "@/components/select-field";
import { Button } from "@/components/ui/button";
import { useBudgetMoney } from "@/lib/budget-money";
import { useBudgetCategories, useBudgetMerchants, useImportCheck, useMe } from "@/lib/queries";
import { useBillWords } from "./bill-words";
import { useImportStatement } from "./budget-writes";
import {
  categoryOf,
  filedByMerchant,
  filingOf,
  importBody,
  isTicked,
  merchantOf,
  unfiled,
  type Filing,
  type LineCheck,
} from "./import-choices";

/** How many lines the preview lists before Show all, which keeps a long statement quick to open. */
const SHOWN_LINES = 200;

/** A category select's value before one is chosen. */
const UNCHOSEN = "";

/**
 * The preview and Import (BUD-7).
 *
 * @param props - The file read and where it goes.
 * @param props.account - The account it goes into, or null while a new one has no name yet.
 * @param props.accountId - The account's id, or null for a new one, for the check.
 * @param props.mapping - The mapping the lines were read by.
 * @param props.fileName - The file's name.
 * @param props.fileKey - What the lines were read from, which names the check's answer.
 * @param props.lines - The lines read, in the file's order.
 * @param props.onImported - Called once the import is in, to clear the file.
 */
export function ImportPreview({
  account,
  accountId,
  mapping,
  fileName,
  fileKey,
  lines,
  onImported,
}: {
  readonly account: NewBudgetImportBody["account"] | null;
  readonly accountId: string | null;
  readonly mapping: StatementMapping;
  readonly fileName: string;
  readonly fileKey: string;
  readonly lines: readonly StatementLine[];
  readonly onImported: () => void;
}) {
  const t = useTranslations("app.budget.import");
  const locale = useLocale();
  const money = useBudgetMoney();
  const categories = (useBudgetCategories(true).data ?? []).filter(
    (category) => !category.archived,
  );
  const kinds = new Map(categories.map((category) => [category.id, category.kind]));
  const payerId = useMe().data?.member?.id ?? "";
  const occurrences = useMemo(() => lineOccurrences(lines), [lines]);
  const wire = useMemo(
    () =>
      lines.map((line, index) => ({
        date: line.date.toString(),
        amount: Number(line.amount),
        payee: line.payee === "" ? null : line.payee,
        note: line.note,
        occurrence: occurrences[index] ?? 0,
      })),
    [lines, occurrences],
  );
  const check = useImportCheck(accountId, wire, fileKey);
  const checks: readonly (LineCheck | undefined)[] = check.data?.lines ?? [];
  const [ticked, setTicked] = useState<ReadonlyMap<number, boolean>>(() => new Map());
  const [filed, setFiled] = useState<ReadonlyMap<number, string>>(() => new Map());
  const [confirmed, setConfirmed] = useState<ReadonlySet<number>>(() => new Set());
  const [picked, setPicked] = useState<ReadonlyMap<number, Filing>>(() => new Map());
  // The line whose merchant is being chosen, and what's typed in its combobox.
  const [choosing, setChoosing] = useState<{ row: number; query: string } | null>(null);
  const merchants = useBudgetMerchants(true).data ?? [];
  const bill = useBillWords();
  // The combobox takes the place of the Merchant… button that opened it, so the focus moves into it.
  const focusOnOpen = useCallback((input: HTMLInputElement | null) => {
    input?.focus();
  }, []);
  const [showAll, setShowAll] = useState(false);
  const write = useImportStatement();
  const choices = { ticked, categories: filed, confirmed, picked };
  const categoryName = (id: string) =>
    categories.find((category) => category.id === id)?.name ?? "";
  const waiting = unfiled(lines, checks, choices);
  const count = lines.filter((line, index) => isTicked(line, checks[index], choices)).length;
  const ready = account !== null && check.data !== undefined && count > 0 && waiting.length === 0;
  const shown = showAll ? lines : lines.slice(0, SHOWN_LINES);

  const day = (date: StatementLine["date"]) =>
    date.toLocaleString(locale, { day: "numeric", month: "short", year: "numeric" });
  const optionsFor = (line: StatementLine) =>
    // The likelier kind first: spending for money out, income for money in, a refund still a choice.
    [...categories]
      .sort((a, b) => Number(likely(b, line)) - Number(likely(a, line)))
      .map((category) => ({
        value: category.id,
        label: category.name,
      }));
  const fileWaiting = (categoryId: string) => {
    const next = new Map(filed);
    for (const row of waiting) next.set(row, categoryId);
    setFiled(next);
  };
  // "Filed by Costco: 80% Groceries · 20% Household" for a merchant across several categories.
  const byMerchantText = (merchant: Filing | null): string => {
    if (merchant === null) return "";
    const parts = merchant.parts ?? [];
    return parts.length > 1
      ? t("byMerchantParts", {
          name: merchant.name,
          parts: proportionsText(parts, categoryName, locale),
        })
      : t("byMerchant", { name: merchant.name });
  };
  const markOf = (lineCheck: LineCheck | undefined): string | null => {
    if (lineCheck?.imported === true) return t("importedBefore");
    if (lineCheck?.similar == null) return null;
    return t("maybe", {
      payee: lineCheck.similar.payee ?? t("noPayee"),
      date: day(lineCheck.similar.date),
    });
  };

  return (
    <section aria-labelledby="import-preview" className="flex flex-col gap-3">
      <h3 id="import-preview" className="text-body font-semibold">
        {t("previewTitle")}
      </h3>
      <p className="text-caption text-text-muted">{t("previewHint")}</p>
      {waiting.length > 0 && (
        <SelectField
          label={t("fileWaiting", { count: waiting.length })}
          value={UNCHOSEN}
          onValueChange={(categoryId) => {
            if (categoryId !== UNCHOSEN) fileWaiting(categoryId);
          }}
          options={[
            { value: UNCHOSEN, label: t("chooseCategory") },
            ...categories.map((category) => ({
              value: category.id,
              label: category.name,
            })),
          ]}
        />
      )}
      <ul aria-label={t("previewTitle")} className="flex flex-col divide-y divide-border">
        {/* What's shown is the lines' start, so a line's place in it is its place among them all. */}
        {shown.map((line, index) => {
          const lineCheck = checks[index];
          const on = isTicked(line, lineCheck, choices);
          const payee = line.payee === "" ? t("noPayee") : line.payee;
          const mark = markOf(lineCheck);
          return (
            <li key={line.row} className="flex flex-wrap items-center gap-3 py-2 text-body">
              <input
                type="checkbox"
                className="size-4 accent-brand"
                aria-label={t("tick", { payee, date: day(line.date) })}
                checked={on}
                disabled={lineCheck?.imported === true}
                onChange={(event) => {
                  setTicked(new Map(ticked).set(line.row, event.target.checked));
                }}
              />
              <span className="w-28 shrink-0 text-caption text-text-muted">{day(line.date)}</span>
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate">{payee}</span>
                {mark !== null && <span className="text-caption text-text-muted">{mark}</span>}
                {on && filedByMerchant(line, lineCheck, choices) && (
                  <span className="text-caption text-text-muted">
                    {byMerchantText(merchantOf(line, lineCheck, choices))}
                  </span>
                )}
                {/* A resemblance is only a suggestion until confirmed, which also learns the payee's text (#1829). */}
                {on && lineCheck?.merchant?.how === "suggested" && !confirmed.has(line.row) && (
                  <span className="flex items-center gap-2 text-caption text-text-muted">
                    {t("suggested", { name: lineCheck.merchant.name })}
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      aria-label={t("confirmFor", { name: lineCheck.merchant.name, payee })}
                      onClick={() => {
                        setConfirmed(new Set(confirmed).add(line.row));
                      }}
                    >
                      {t("confirm")}
                    </Button>
                  </span>
                )}
              </span>
              <span className="tabular-nums">{formatMoney(line.amount, money)}</span>
              {on &&
                (choosing?.row === line.row ? (
                  <MerchantCombobox
                    className="w-56"
                    hideLabel
                    inputRef={focusOnOpen}
                    value={choosing.query}
                    onValueChange={(query) => {
                      setChoosing({ row: line.row, query });
                    }}
                    // Merchants are added on the Merchants page or by quick add; here one is only chosen.
                    {...merchantOptions(choosing.query, merchants, [], false)}
                    onChoose={(option) => {
                      if (option.kind === "merchant") {
                        setPicked(new Map(picked).set(line.row, filingOf(option.merchant)));
                        // The merchant files it, unless the person chooses a category again.
                        const next = new Map(filed);
                        next.delete(line.row);
                        setFiled(next);
                      }
                      setChoosing(null);
                    }}
                    words={{ ...bill.merchant, label: t("merchantFor", { payee }) }}
                  />
                ) : (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    aria-label={t("merchantFor", { payee })}
                    onClick={() => {
                      setChoosing({ row: line.row, query: "" });
                    }}
                  >
                    {merchantOf(line, lineCheck, choices)?.name ?? t("chooseMerchant")}
                  </Button>
                ))}
              {on && (
                <SelectField
                  hideLabel
                  label={t("categoryFor", { payee })}
                  value={categoryOf(line, lineCheck, choices) ?? UNCHOSEN}
                  onValueChange={(categoryId) => {
                    if (categoryId === UNCHOSEN) return;
                    setFiled(new Map(filed).set(line.row, categoryId));
                  }}
                  options={[{ value: UNCHOSEN, label: t("chooseCategory") }, ...optionsFor(line)]}
                />
              )}
            </li>
          );
        })}
      </ul>
      {!showAll && lines.length > SHOWN_LINES && (
        <Button
          variant="outline"
          className="self-start"
          onClick={() => {
            setShowAll(true);
          }}
        >
          {t("showAll", { count: lines.length })}
        </Button>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <FocusableButton
          disabled={!ready || write.isPending}
          onClick={() => {
            if (account === null) return;
            const body = importBody({
              account,
              mapping,
              fileName,
              lines,
              occurrences,
              checks,
              choices,
              kinds,
              payerId,
            });
            write.mutate(body, {
              onSuccess: (result) => {
                toast(
                  t("imported", { added: result.import.added, skipped: result.import.skipped }),
                );
                onImported();
              },
            });
          }}
        >
          {write.isPending ? t("importing") : t("import", { count })}
        </FocusableButton>
        <p role="status" className="text-caption text-text-muted">
          {account === null
            ? t("nameFirst")
            : check.isError
              ? t("checkFailed")
              : waiting.length > 0
                ? t("needCategories", { count: waiting.length })
                : null}
        </p>
        {write.isError && (
          <p role="alert" className="text-caption text-member-coral-ink">
            {t("importFailed")}
          </p>
        )}
      </div>
    </section>
  );
}

/**
 * Whether a category is the likelier kind for a line: spending for money out, income for money in.
 *
 * @param category - The category.
 * @param line - The line.
 * @returns True when its kind matches the line's direction.
 */
function likely(category: BudgetCategory, line: StatementLine): boolean {
  return (category.kind === "expense") === line.amount < 0n;
}
