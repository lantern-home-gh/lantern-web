// quick-spend-row.tsx: quick add's row: the amount, the merchant combobox, the memo, the day, and Add, then the
// categories the merchant's proportions give, each changeable, and the adult's own split for it in a line.

// BUD-9 (#1831). Keyboard first: the amount, Tab, a few letters, Enter. Its rules are spend-draft.ts's; the screen
// around it sends what Enter asks for. Under a category's transactions it's a card of its own (#1902).
"use client";

import type { BudgetCategoryKind, BudgetMerchant, MoneyLocale } from "@app/shared";
import { PlusIcon } from "lucide-react";
import { useRef, type ReactNode } from "react";
import { DateField } from "@/components/date-field";
import { TextField } from "@/components/text-field";
import { Button } from "@/components/ui/button";
import { BillPartsEditor, type BillPartsWords } from "./bill-parts-editor";
import { MerchantCombobox, type MerchantComboboxWords } from "./merchant-combobox";
import {
  merchantOptions,
  totalOf,
  withAmount,
  withMerchant,
  withNewMerchant,
  withQuery,
  type SpendDraft,
} from "./spend-draft";

/** The row's words. */
export interface QuickSpendWords {
  readonly amount: string;
  readonly amountPlaceholder: string;
  readonly date: string;
  readonly pickDate: string;
  readonly memo: string;
  readonly add: string;
  readonly merchant: MerchantComboboxWords;
  readonly parts: BillPartsWords;
}

/**
 * Quick add's row.
 *
 * @param props - The row.
 * @param props.draft - The row as typed.
 * @param props.onChange - Takes it changed.
 * @param props.onSubmit - Asked to add the row as it then is: Enter in any field, Add, or Enter choosing a merchant.
 * @param props.merchants - The household's merchants.
 * @param props.recent - Merchants' ids, the most recently used first.
 * @param props.online - Whether "New merchant…" can be offered.
 * @param props.categories - The categories a part may be filed under.
 * @param props.money - The household's currency and locale.
 * @param props.weekStart - The household's first day of the week, for the day's grid.
 * @param props.locale - The household's locale.
 * @param props.newKey - A key for each new part.
 * @param props.words - Its words.
 * @param props.splitLine - The adult's own split for the merchant in words, or null for none.
 * @param props.sending - What was added is on its way, so Add spins; the next can still be added.
 * @param props.waiting - A new merchant is being added first, so Add spins and can't be pressed until it's there.
 * @param props.error - Why the last Add didn't go, or null.
 * @param props.actions - More buttons beside Add.
 */
export function QuickSpendRow({
  draft,
  onChange,
  onSubmit,
  merchants,
  recent,
  online,
  categories,
  money,
  weekStart,
  locale,
  newKey,
  words,
  splitLine,
  sending = false,
  waiting = false,
  error,
  actions,
}: {
  readonly draft: SpendDraft;
  readonly onChange: (draft: SpendDraft) => void;
  readonly onSubmit: (draft: SpendDraft) => void;
  readonly merchants: readonly BudgetMerchant[];
  readonly recent: readonly string[];
  readonly online: boolean;
  readonly categories: readonly {
    readonly id: string;
    readonly name: string;
    readonly kind: BudgetCategoryKind;
  }[];
  readonly money: MoneyLocale;
  readonly weekStart: number;
  readonly locale: string;
  readonly newKey: () => string;
  readonly words: QuickSpendWords;
  readonly splitLine: string | null;
  readonly sending?: boolean;
  readonly waiting?: boolean;
  readonly error: string | null;
  readonly actions?: ReactNode;
}) {
  const merchantRef = useRef<HTMLInputElement>(null);
  const { options, highlight } = merchantOptions(
    draft.merchantId === null && draft.newMerchant === null ? draft.query : "",
    merchants,
    recent,
    online,
  );
  const amount = (
    <TextField
      label={words.amount}
      placeholder={words.amountPlaceholder}
      inputMode="decimal"
      autoComplete="off"
      value={draft.amount}
      onChange={(event) => {
        const next = withAmount(draft, event.target.value, money);
        onChange(next.draft);
        // "42.50 costco": the words went to the merchant's search, so the typing carries on there.
        if (next.moved) merchantRef.current?.focus();
      }}
    />
  );
  const merchant = (className: string) => (
    <MerchantCombobox
      className={className}
      inputRef={merchantRef}
      value={draft.query}
      onValueChange={(text) => {
        onChange(withQuery(draft, text, money));
      }}
      options={options}
      highlight={highlight}
      onChoose={(option, submit) => {
        const next =
          option.kind === "new"
            ? withNewMerchant(draft, option.name)
            : withMerchant(
                draft,
                option.merchant,
                option.why === "alias" || option.why === "suggested" ? option.why : "picked",
                money,
                newKey,
              );
        onChange(next);
        if (submit) onSubmit(next);
      }}
      words={words.merchant}
    />
  );
  // Sent as the transaction's note (#1888), queued with it, so offline too.
  const memo = (
    <TextField
      label={words.memo}
      autoComplete="off"
      maxLength={1000}
      value={draft.memo}
      onChange={(event) => {
        onChange({ ...draft, memo: event.target.value });
      }}
    />
  );
  const date = (
    <DateField
      label={words.date}
      value={draft.date}
      onValueChange={(day) => {
        onChange({ ...draft, date: day });
      }}
      weekStart={weekStart}
      locale={locale}
      pickLabel={words.pickDate}
    />
  );
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit(draft);
      }}
    >
      <div className="flex flex-wrap items-end gap-2">
        <div className="w-32">{amount}</div>
        {merchant("min-w-48 flex-1")}
        <div className="min-w-40 flex-1">{memo}</div>
        <div className="w-44">{date}</div>
        {/* The spinner takes the plus's place, so the row keeps its shape (#2089). */}
        <Button type="submit" pending={sending || waiting} pressableWhilePending disabled={waiting}>
          <PlusIcon data-icon="inline-start" />
          {words.add}
        </Button>
        {actions}
      </div>
      <BillPartsEditor
        parts={draft.parts}
        onChange={(parts) => {
          onChange({ ...draft, parts });
        }}
        total={totalOf(draft, money)}
        categories={categories}
        money={money}
        newKey={newKey}
        words={words.parts}
      />
      {splitLine !== null && <p className="text-caption text-text-muted">{splitLine}</p>}
      {error !== null && (
        <p role="alert" className="text-caption text-member-coral-ink">
          {error}
        </p>
      )}
    </form>
  );
}
