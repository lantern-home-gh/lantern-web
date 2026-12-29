// entry-editor.tsx: the transaction editor: amount, day, merchant, payee, its category or parts, memo, each spending
// part's split with other adults, and a saved one's receipt, added or changed by the payer.
"use client";

import {
  amountFieldText,
  entryParts,
  formatMoney,
  newUuidv7,
  readAmount,
  Temporal,
  type BudgetEntry,
  type BudgetEntryPart,
  type BudgetMerchant,
  type BudgetSplitPart,
  type MoneyLocale,
  type SpendingProposal,
} from "@app/shared";
import { useLocale, useTranslations } from "next-intl";
import { useRef, useState, type ComponentProps } from "react";
import { toast } from "sonner";
import {
  keptParts,
  lonePart,
  partMinor,
  partsProblem,
  proportionsOf,
  retotal,
  sameProportions,
  splitValueOf,
  type BillPart,
} from "@/components/budget/bill-parts";
import { BillPartsEditor } from "@/components/budget/bill-parts-editor";
import { MerchantCombobox } from "@/components/budget/merchant-combobox";
import {
  ReceiptSuggestions,
  type ReceiptSuggestionRow,
} from "@/components/budget/receipt-suggestions";
import { proportionsText } from "@/components/budget/proportions-draft";
import {
  merchantOptions,
  resolveTyped,
  withMerchant,
  withNewMerchant,
  withQuery,
  type SpendDraft,
} from "@/components/budget/spend-draft";
import { SplitControl, splitOf, type SplitValue } from "@/components/budget/split-control";
import { DateField } from "@/components/date-field";
import {
  ResponsiveDialog,
  ResponsiveDialogBody,
  ResponsiveDialogFooter,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
} from "@/components/responsive-dialog";
import { TextField } from "@/components/text-field";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { useOffline } from "@/lib/connectivity";
import { useDemoMode } from "@/lib/demo-mode";
import { useBudgetMoney } from "@/lib/budget-money";
import { useBudgetCategories, useBudgetMerchants, useHousehold, useMembers } from "@/lib/queries";
import { useBudgetWrites } from "@/lib/offline-writes-budget";
import { reportEvent } from "@/lib/reports";
import { budgetEntryEvent } from "@/lib/report-events";
import { useBillWords } from "./bill-words";
import { useAttachReceipt, useMerchantWrites, useRepeatWrites } from "./budget-writes";
import { ReceiptPicker, ReceiptRead, ReceiptView, type ChosenReceipt } from "./receipt";
import {
  applySuggestion,
  formParts,
  receiptSuggestions,
  type ReceiptForm,
  type ReceiptSuggestion,
} from "./receipt-suggestions";
import { TieSection } from "./tie-section";
import { merchantNameFor, payeeWordsFor } from "./merchant-draft";

/** What a new transaction starts with: its amount, category, payee, and day. */
export interface EntryDraft {
  readonly amount: string;
  readonly categoryId: string;
  readonly payee: string;
  readonly date: string;
}

/**
 * The editor (SPEC Section 8.14): a dialog that adds a transaction, or changes one the signed-in adult paid.
 *
 * @param props - The dialog.
 * @param props.open - Whether it's open.
 * @param props.onOpenChange - Opens or closes it.
 * @param props.entry - The transaction to change, or null to add one.
 * @param props.draft - What a new one starts with.
 * @param props.meId - The signed-in adult, who pays.
 * @param props.finalFocus - Where the focus goes as it closes, for an opener a delete takes away; its opener by default.
 */
export function EntryEditor({
  open,
  onOpenChange,
  entry,
  draft,
  meId,
  finalFocus,
}: {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly entry: BudgetEntry | null;
  readonly draft: EntryDraft;
  readonly meId: string;
  readonly finalFocus?: ComponentProps<typeof ResponsiveDialog>["finalFocus"];
}) {
  const t = useTranslations("app.budget.editor");
  return (
    <ResponsiveDialog
      open={open}
      onOpenChange={onOpenChange}
      finalFocus={finalFocus}
      // Wide on a desktop, so the amount and day, and the merchant and payee, share rows and a bill's parts and splits
      // have room (#1912); the phone's sheet, below md, is as it was.
      className="md:max-w-3xl"
    >
      <ResponsiveDialogHeader>
        <ResponsiveDialogTitle>{entry === null ? t("add") : t("edit")}</ResponsiveDialogTitle>
      </ResponsiveDialogHeader>
      {open && (
        <EntryForm
          entry={entry}
          draft={draft}
          meId={meId}
          onDone={() => {
            onOpenChange(false);
          }}
        />
      )}
    </ResponsiveDialog>
  );
}

/**
 * The editor's form, seeded once as it opens.
 *
 * @param props - The form.
 * @param props.entry - The transaction to change, or null.
 * @param props.draft - What a new one starts with.
 * @param props.meId - The payer.
 * @param props.onDone - Closes the editor once saved, or on Cancel.
 */
function EntryForm({
  entry,
  draft,
  meId,
  onDone,
}: {
  readonly entry: BudgetEntry | null;
  readonly draft: EntryDraft;
  readonly meId: string;
  readonly onDone: () => void;
}) {
  const t = useTranslations("app.budget.editor");
  const words = useBillWords();
  const locale = useLocale();
  const money = useBudgetMoney();
  const household = useHousehold();
  const before = entry === null ? [] : entryParts(entry);
  const categories = (useBudgetCategories(true).data ?? []).filter(
    (category) => !category.archived || before.some((part) => part.categoryId === category.id),
  );
  const adults = (useMembers().data ?? []).filter(
    (member) => member.id !== meId && (member.role === "adult" || member.role === "admin"),
  );
  const knownMerchants = useBudgetMerchants(true).data ?? [];
  // The amount, the merchant, the parts, and the day are quick add's row (BUD-9); the payee and memo are the editor's.
  const [bill, setBill] = useState<SpendDraft>(() =>
    startBill(entry, draft, money, knownMerchants),
  );
  const [payee, setPayee] = useState(entry?.payee ?? draft.payee);
  const [note, setNote] = useState(entry?.note ?? "");
  // Each part's split by its key; a part without one takes the merchant's preference on a new bill, else nobody.
  const [splits, setSplits] = useState<Readonly<Record<string, SplitValue>>>(() =>
    Object.fromEntries(before.map((part) => [part.id, splitFrom(part.split, meId, money)])),
  );
  const [error, setError] = useState<string | null>(null);
  const writes = useBudgetWrites();
  const repeats = useRepeatWrites();
  const merchants = useMerchantWrites();
  const offline = useOffline();
  const [repeat, setRepeat] = useState(false);
  const [deleting, setDeleting] = useState(false);
  // Saving is several requests one after the other (a receipt, a new merchant, the transaction, a repeat), so Save's
  // spinner follows the whole of it rather than each.
  const [saving, setSaving] = useState(false);
  const [removing, setRemoving] = useState(false);
  // A receipt chosen for a saved transaction, kept by Save (BUD-8, #2040), and the read whose suggestions were skipped.
  const demo = useDemoMode();
  const attach = useAttachReceipt();
  const [pickedReceipt, setPickedReceipt] = useState<ChosenReceipt | null>(null);
  const [skipped, setSkipped] = useState<string | null>(null);
  const receiptButtonRef = useRef<HTMLButtonElement>(null);
  // Its payer's own saved transaction; never in the demo, which keeps no uploads.
  const mayAttach = entry !== null && entry.paidByMemberId === meId && !demo;
  const read = readAmount(bill.amount, money);
  const total = read.ok ? read.minor : null;
  const kindOf = (id: string) => categories.find((category) => category.id === id)?.kind;
  const merchant = knownMerchants.find((candidate) => candidate.id === bill.merchantId);
  const preference = entry === null ? splitValueOf(merchant?.split ?? null) : splitValueOf(null);
  const splitOfPart = (key: string) => splits[key] ?? preference;
  const several = keptParts(bill.parts, money).length > 1 || bill.parts.length > 1;
  const { options, highlight } = merchantOptions(
    bill.merchantId === null && bill.newMerchant === null ? bill.query : "",
    knownMerchants,
    [],
    !offline,
  );

  /**
   * Each kept part with its amount and the split it's sent with: the split control's for spending (the payer alone
   * when nobody's chosen), none for income, which is never split (BUD-4).
   *
   * @param parts - The parts kept.
   * @returns The parts, or null when a split doesn't hold.
   */
  function workedParts(
    parts: readonly BillPart[],
  ): { categoryId: string; amount: bigint; split: BudgetSplitPart[] | undefined }[] | null {
    const out = [];
    for (const part of parts) {
      const amount = partMinor(part, money) ?? 0n;
      const spending = kindOf(part.categoryId) === "expense";
      const worked = spending ? splitOf(amount, meId, splitOfPart(part.key), money) : null;
      if (worked?.valid === false) return null;
      const split =
        worked === null
          ? spending
            ? [{ memberId: meId, amount: Number(amount) }]
            : undefined
          : worked.parts.map((share) => ({
              memberId: share.memberId,
              amount: Number(share.amount),
            }));
      out.push({ categoryId: part.categoryId, amount, split });
    }
    return out;
  }

  /**
   * Checks the form, and adds or changes the transaction, a new merchant added first while online.
   *
   * Side effects: `POST /budget/merchants` for a new merchant; a queued `POST` or `PATCH` to the budget's transactions;
   *   a repeat's `POST`; the refile offer's toast; closes the editor once saved or queued.
   */
  async function save() {
    const resolved = resolveTyped(bill, knownMerchants, money, () => newUuidv7());
    const parts = resolved === bill || entry === null ? resolved.parts : bill.parts;
    const filed = { ...resolved, parts };
    setBill(filed);
    const problem =
      total === null || total === 0n
        ? t("amountError")
        : (() => {
            const found = partsProblem(parts, total, kindOf, money);
            return found === null ? null : words.problem(found);
          })();
    const worked = problem === null ? workedParts(keptParts(parts, money)) : null;
    const shown = problem ?? (worked === null ? t("splitError") : null);
    setError(shown);
    if (shown !== null || total === null || worked === null) return;
    setSaving(true);
    // The receipt goes first, so one that doesn't leaves the transaction as it was (BUD-8, #2040).
    if (pickedReceipt !== null && entry !== null) {
      try {
        await attach.mutateAsync({ entryId: entry.id, file: pickedReceipt.file });
      } catch {
        setError(t("receiptSaveError"));
        return;
      }
    }
    const chosen = knownMerchants.find((candidate) => candidate.id === filed.merchantId);
    let merchantId = chosen?.id ?? null;
    if (filed.newMerchant !== null && !offline) {
      try {
        const made = await merchants.add.mutateAsync({
          name: filed.newMerchant,
          patterns: [],
          parts: proportionsOf(worked),
        });
        merchantId = made.id;
      } catch {
        setError(t("newMerchantFailed", { name: filed.newMerchant }));
        return;
      }
    }
    const written = payee.trim() === "" ? null : payee.trim();
    // Choosing a merchant for a payee keeps its text as an alias (#1829): picked or confirmed here, or added new.
    const learn =
      merchantId !== null && written !== null && merchantId !== (entry?.merchantId ?? null);
    const [only] = worked;
    const body = {
      date: filed.date,
      amount: Number(total),
      payee: written ?? chosen?.name ?? filed.newMerchant ?? null,
      note: note.trim() === "" ? null : note.trim(),
      merchantId,
      ...(learn ? { learnAlias: true } : {}),
      ...(worked.length === 1 && only !== undefined
        ? {
            categoryId: only.categoryId,
            // A lone part's split taken back to nobody, on a transaction that was split, sends the whole as the payer's.
            ...(only.split === undefined || (only.split.length === 1 && !wasSplit(entry))
              ? {}
              : { split: only.split }),
          }
        : {
            parts: worked.map((part) => ({
              categoryId: part.categoryId,
              amount: Number(part.amount),
              ...(part.split === undefined ? {} : { split: part.split }),
            })),
          }),
    };
    try {
      if (entry === null) {
        await writes.create({ id: newUuidv7(), ...body }, meId);
        reportEvent(budgetEntryEvent("editor", body));
      } else await writes.update(entry.id, body);
    } catch {
      setError(t("saveError"));
      return;
    }
    if (entry !== null) offerRefile(entry, worked, merchantId);
    // This month's is the transaction just typed, so the repeat's copies start next month on the same day (BUD-3).
    if (entry === null && repeat && worked.length === 1 && only !== undefined) {
      const day = Temporal.PlainDate.from(filed.date);
      try {
        await repeats.create.mutateAsync({
          id: newUuidv7(),
          dayOfMonth: day.day,
          entry: {
            amount: body.amount,
            payee: body.payee,
            note: body.note,
            categoryId: only.categoryId,
            ...("split" in body && body.split !== undefined ? { split: body.split } : {}),
          },
          startMonth: day.toPlainYearMonth().add({ months: 1 }).toString(),
        });
      } catch {
        setError(t("repeatError"));
        return;
      }
    }
    onDone();
  }

  /**
   * After a transaction is refiled, the offer that follows (BUD-9): with a merchant, to make its parts the merchant's
   * proportions from now on, when they differ; an imported one without a merchant, to make its payee a merchant under
   * its category.
   *
   * @param was - The transaction as it was.
   * @param parts - Its parts as saved.
   * @param merchantId - Its merchant as saved, or null.
   * Side effects: a toast, whose action writes the merchant (online only) and toasts how it went.
   */
  function offerRefile(
    was: BudgetEntry,
    parts: readonly { readonly categoryId: string; readonly amount: bigint }[],
    merchantId: string | null,
  ) {
    if (sameParts(entryParts(was), parts)) return;
    const proportions = proportionsOf(parts);
    const merchantNow = knownMerchants.find((candidate) => candidate.id === merchantId);
    if (merchantNow !== undefined) {
      if (!sameProportions(proportions, merchantNow.parts)) {
        offerProportions(merchantNow, proportions);
      }
      return;
    }
    const [only, ...more] = parts;
    if (only !== undefined && more.length === 0 && merchantId === null) {
      offerMerchant(was, only.categoryId);
    }
  }

  /**
   * After an imported transaction with no merchant is refiled, offers to make its payee a merchant under that category
   * (BUD-9, in place of payee rules' offer): a toast whose Add merchant adds one named from the payee's leading words
   * (`payeeWordsFor`), matching them, and files this transaction with it; online only.
   *
   * @param was - The transaction as it was.
   * @param chosen - The category it's filed under now.
   * Side effects: a toast; on Add merchant, `POST /budget/merchants`, the transaction's update, and another toast saying
   *   how it went.
   */
  function offerMerchant(was: BudgetEntry, chosen: string) {
    const leading = payeeWordsFor(was.payee ?? "");
    const category = categories.find((candidate) => candidate.id === chosen);
    if (was.source !== "csv" || leading === "" || category === undefined) return;
    const merchantName = merchantNameFor(leading);
    const { name } = category;
    toast(t("makeMerchant", { words: leading, category: name }), {
      duration: 10_000,
      action: {
        label: t("makeMerchantAction"),
        onClick: () => {
          merchants.add
            .mutateAsync({
              name: merchantName,
              patterns: [{ kind: "contains", pattern: leading }],
              parts: [{ categoryId: chosen, share: 10_000 }],
            })
            .then(
              async (made) => {
                toast(t("merchantSaved", { name: made.name, category: name }));
                await writes.update(was.id, { merchantId: made.id });
              },
              () => toast(t("merchantFailed", { name: merchantName })),
            );
        },
      },
    });
  }

  /**
   * Offers to make a refiled bill's parts its merchant's proportions (BUD-9): "File Costco under Groceries from now on?"
   * for one category, "Use these proportions for Costco?" for several; Update sets them for every adult's new bills.
   *
   * @param merchantNow - The bill's merchant.
   * @param proportions - The bill's parts as proportions.
   * Side effects: a toast; on Update, `PATCH /budget/merchants/:id` and another toast saying how it went.
   */
  function offerProportions(
    merchantNow: BudgetMerchant,
    proportions: readonly { readonly categoryId: string; readonly share: number }[],
  ) {
    const nameOf = (id: string) => categories.find((category) => category.id === id)?.name ?? "";
    const [only] = proportions;
    const offer =
      proportions.length === 1 && only !== undefined
        ? t("useForMerchant", { category: nameOf(only.categoryId), name: merchantNow.name })
        : t("useProportions", {
            name: merchantNow.name,
            parts: proportionsText(proportions, nameOf, locale),
          });
    toast(offer, {
      duration: 10_000,
      action: {
        label: t("useForMerchantAction"),
        onClick: () => {
          merchants.update
            .mutateAsync({ id: merchantNow.id, patch: { parts: [...proportions] } })
            .then(
              () => toast(t("proportionsSaved", { name: merchantNow.name })),
              () => toast(t("merchantUpdateFailed", { name: merchantNow.name })),
            );
        },
      },
    });
  }

  /**
   * Uses a receipt's suggestions in the form, in order (BUD-8, #2040). Nothing is saved until Save.
   *
   * @param used - The suggestions used.
   */
  function takeSuggestions(used: readonly ReceiptSuggestion[]) {
    const next = used.reduce<ReceiptForm>(
      (form, suggestion) =>
        applySuggestion(form, suggestion, {
          money,
          merchants: knownMerchants,
          newKey: () => newUuidv7(),
        }),
      { bill, payee },
    );
    setBill(next.bill);
    setPayee(next.payee);
    setError(null);
  }

  /**
   * A suggestion in words, as its row shows it beside the form's value now.
   *
   * @param suggestion - What the receipt says.
   * @returns Its row, or none for a merchant no longer listed.
   */
  function suggestionRow(suggestion: ReceiptSuggestion): ReceiptSuggestionRow[] {
    const shown = (minor: bigint) => formatMoney(minor, money);
    const day = (iso: string) =>
      Temporal.PlainDate.from(iso).toLocaleString(locale, {
        day: "numeric",
        month: "short",
        year: "numeric",
      });
    const partsWords = (parts: readonly { categoryId: string; amount: bigint }[]) =>
      parts
        .map(
          (part) =>
            `${categories.find((category) => category.id === part.categoryId)?.name ?? ""} ${shown(part.amount)}`,
        )
        .join(" · ");
    switch (suggestion.kind) {
      case "amount":
        return [
          {
            key: "amount",
            field: t("receiptFields.amount"),
            useLabel: t("receiptUse.amount"),
            value: shown(suggestion.amount),
            now: total === null ? null : shown(total),
          },
        ];
      case "merchant": {
        const named = knownMerchants.find((one) => one.id === suggestion.merchantId);
        if (named === undefined) return [];
        return [
          {
            key: "merchant",
            field: t("receiptFields.merchant"),
            useLabel: t("receiptUse.merchant"),
            value: named.name,
            now: merchant?.name ?? null,
          },
        ];
      }
      case "payee":
        return [
          {
            key: "payee",
            field: t("receiptFields.payee"),
            useLabel: t("receiptUse.payee"),
            value: suggestion.payee,
            now: payee.trim() === "" ? null : payee.trim(),
          },
        ];
      case "date":
        return [
          {
            key: "date",
            field: t("receiptFields.date"),
            useLabel: t("receiptUse.date"),
            value: day(suggestion.date),
            now: day(bill.date),
          },
        ];
      case "parts": {
        const now = formParts(bill, money);
        return [
          {
            key: "parts",
            field: t("receiptFields.parts"),
            useLabel: t("receiptUse.parts"),
            value: partsWords(suggestion.parts),
            now: now.length === 0 ? null : partsWords(now),
          },
        ];
      }
    }
  }

  /**
   * The suggestions panel for what the receipt says, beside the form's values (BUD-8, #2040).
   *
   * @param spending - The receipt's first spending, as the AI read it.
   * @param readId - The read, so Skip closes it for good.
   * @returns The panel.
   */
  function suggestionsFor(spending: SpendingProposal, readId: string) {
    const suggestions = receiptSuggestions(spending, { bill, payee }, money);
    return (
      <ReceiptSuggestions
        rows={suggestions.flatMap(suggestionRow)}
        words={{
          title: t("receiptSays"),
          now: (value) => t("receiptNow", { value }),
          use: t("useSuggestion"),
          useAll: t("useAll"),
          skip: t("skipSuggestions"),
          done: t("receiptMatches"),
        }}
        onUse={(key) => {
          takeSuggestions(suggestions.filter((suggestion) => suggestion.kind === key));
        }}
        onUseAll={() => {
          takeSuggestions(suggestions);
        }}
        onSkip={() => {
          setSkipped(readId);
          // The panel goes, so the focus goes back to the receipt's button rather than to the page.
          receiptButtonRef.current?.focus();
        }}
      />
    );
  }

  return (
    <form
      className="contents"
      onSubmit={(event) => {
        event.preventDefault();
        void save().finally(() => {
          setSaving(false);
        });
      }}
    >
      <ResponsiveDialogBody className="flex flex-col gap-4">
        {/* In pairs from md, in the same order a keyboard and a screen reader meet them: amount, day, merchant, payee. */}
        <div className="grid gap-4 md:grid-cols-2">
          <TextField
            label={t("amount")}
            description={t("amountHint")}
            inputMode="decimal"
            value={bill.amount}
            onChange={(event) => {
              setBill({
                ...bill,
                amount: event.target.value,
                parts: retotal(bill.parts, amountOf(event.target.value, money), money),
              });
            }}
            error={bill.amount !== "" && !read.ok ? t("amountError") : undefined}
          />
          <DateField
            label={t("date")}
            value={bill.date}
            onValueChange={(date) => {
              setBill({ ...bill, date });
            }}
            weekStart={household.data?.weekStart ?? 1}
            locale={locale}
            pickLabel={t("pickDate")}
          />
        </div>
        <div className="grid gap-4 md:grid-cols-2">
          <MerchantCombobox
            // The merchants may load after the form opens, so a chosen merchant shows by its name once they have.
            value={bill.query === "" && merchant !== undefined ? merchant.name : bill.query}
            onValueChange={(text) => {
              const next = withQuery(bill, text, money);
              // An existing bill keeps its parts whatever its merchant becomes.
              setBill(entry === null ? next : { ...next, parts: bill.parts, fromMerchant: false });
            }}
            options={options}
            highlight={highlight}
            onChoose={(option, submit) => {
              const next =
                option.kind === "new"
                  ? withNewMerchant(bill, option.name)
                  : withMerchant(bill, option.merchant, "picked", money, () => newUuidv7());
              setBill(entry === null ? next : { ...next, parts: bill.parts, fromMerchant: false });
              if (submit) setError(null);
            }}
            words={words.merchant}
          />
          <TextField
            label={t("payee")}
            value={payee}
            autoComplete="off"
            onChange={(event) => {
              setPayee(event.target.value);
            }}
          />
        </div>
        <BillPartsEditor
          parts={bill.parts}
          onChange={(parts) => {
            setBill({ ...bill, parts });
          }}
          total={total}
          categories={categories}
          money={money}
          newKey={() => newUuidv7()}
          words={words.parts}
          renderSplit={(part) =>
            // Income is never split: shared bills are spending, and each adult records their own income (BUD-4).
            kindOf(part.categoryId) === "expense" && adults.length > 0 ? (
              <SplitControl
                total={partMinor(part, money)}
                payerId={meId}
                adults={adults.map((adult) => ({
                  id: adult.id,
                  name: adult.name,
                  color: adult.color,
                }))}
                value={splitOfPart(part.key)}
                onChange={(value) => {
                  setSplits({ ...splits, [part.key]: value });
                }}
                money={money}
                words={{
                  splitWith: several
                    ? t("splitPartWith", {
                        category: categories.find((c) => c.id === part.categoryId)?.name ?? "",
                      })
                    : t("splitWith"),
                  modeLabel: t("splitMode"),
                  modes: { equal: t("equally"), amounts: t("amounts"), percent: t("percent") },
                  shareOf: (name) => t("shareOf", { name }),
                  payer: t("you"),
                  invalid: t("splitError"),
                }}
              />
            ) : null
          }
        />
        <TextField
          label={t("note")}
          value={note}
          onChange={(event) => {
            setNote(event.target.value);
          }}
        />
        {entry?.hasReceipt === true && <ReceiptView entryId={entry.id} />}
        {/* Add a receipt… (BUD-8, #2040): its payer's own saved transaction, the AI's suggestions once it's read. */}
        {entry !== null && mayAttach && (
          <ReceiptPicker
            entryId={entry.id}
            hasReceipt={entry.hasReceipt === true}
            chosen={pickedReceipt}
            onChoose={setPickedReceipt}
            buttonRef={receiptButtonRef}
          />
        )}
        {mayAttach && pickedReceipt?.readId != null && pickedReceipt.readId !== skipped && (
          <ReceiptRead readId={pickedReceipt.readId}>
            {(spending) => suggestionsFor(spending, pickedReceipt.readId ?? "")}
          </ReceiptRead>
        )}
        {/* Pays back… or Paid back by… (BUD-10): a saved transaction its payer may tie. */}
        {entry !== null && entry.paidByMemberId === meId && (
          <TieSection entry={entry} meId={meId} />
        )}
        {entry === null && !several && (
          // Its copies are added by the server, so a repeat is made online only; a repeat is one category.
          <div className="flex items-center justify-between gap-3">
            <div className="flex flex-col">
              <span id="budget-repeat" className="text-body font-semibold">
                {t("repeat")}
              </span>
              <span className="text-caption text-text-muted">
                {offline ? t("repeatOffline") : t("repeatHint")}
              </span>
            </div>
            <Switch
              aria-labelledby="budget-repeat"
              checked={repeat && !offline}
              disabled={offline}
              onCheckedChange={setRepeat}
            />
          </div>
        )}
        {error !== null && (
          <p role="alert" className="text-caption text-member-coral-ink">
            {error}
          </p>
        )}
      </ResponsiveDialogBody>
      <ResponsiveDialogFooter>
        {/* Deleting asks first; it's soft on the server, purged after 30 days (BUD-3). */}
        {entry !== null &&
          (deleting ? (
            <Button
              type="button"
              variant="destructive"
              pending={removing}
              onClick={() => {
                setRemoving(true);
                writes.remove(entry).then(onDone, () => {
                  setRemoving(false);
                  setError(t("saveError"));
                });
              }}
            >
              {t("confirmDelete")}
            </Button>
          ) : (
            <Button
              type="button"
              variant="ghost"
              onClick={() => {
                setDeleting(true);
              }}
            >
              {t("delete")}
            </Button>
          ))}
        <Button type="button" variant="ghost" onClick={onDone}>
          {t("cancel")}
        </Button>
        <Button type="submit" pending={saving} disabled={removing}>
          {t("save")}
        </Button>
      </ResponsiveDialogFooter>
    </form>
  );
}

/**
 * An amount field's minor units.
 *
 * @param text - The field.
 * @param money - The household's currency and locale.
 * @returns The amount, or null while it doesn't read.
 */
function amountOf(text: string, money: MoneyLocale): bigint | null {
  const read = readAmount(text, money);
  return read.ok ? read.minor : null;
}

/**
 * The bill the editor starts with: a transaction's own total, merchant, parts (as weights of its total, so changing
 * the total keeps their proportions), and day; or the draft's, for a new one.
 *
 * @param entry - The transaction, or null for a new one.
 * @param draft - What a new one starts with.
 * @param money - The household's currency and locale.
 * @param merchants - The household's merchants, for the merchant's name.
 * @returns The bill.
 */
function startBill(
  entry: BudgetEntry | null,
  draft: EntryDraft,
  money: MoneyLocale,
  merchants: readonly BudgetMerchant[],
): SpendDraft {
  if (entry === null) {
    const amount = amountOf(draft.amount, money);
    return {
      amount: draft.amount,
      query: "",
      merchantId: null,
      how: null,
      newMerchant: null,
      payee: null,
      parts: retotal([lonePart(newUuidv7(), draft.categoryId)], amount, money),
      fromMerchant: false,
      startCategoryId: draft.categoryId,
      date: draft.date,
      memo: "",
      keepsCategory: false,
    };
  }
  const merchantId = entry.merchantId ?? null;
  const name = merchants.find((merchant) => merchant.id === merchantId)?.name ?? "";
  const parts = entryParts(entry);
  const weights = proportionsOf(
    parts.map((part) => ({ categoryId: part.id, amount: BigInt(part.amount) })),
  );
  return {
    amount: amountFieldText(BigInt(entry.amount), money),
    query: name,
    merchantId,
    how: merchantId === null ? null : "picked",
    newMerchant: null,
    payee: null,
    parts: parts.map((part, index) => ({
      key: part.id,
      categoryId: part.categoryId,
      text: amountFieldText(BigInt(part.amount), money),
      touched: false,
      weight: weights[index]?.share ?? 0,
    })),
    fromMerchant: false,
    startCategoryId: parts[0]?.categoryId ?? "",
    date: entry.date.toString(),
    memo: "",
    keepsCategory: false,
  };
}

/**
 * Whether a transaction was split with another adult before this edit.
 *
 * @param entry - The transaction, or null for a new one.
 * @returns True when some part had someone else's share.
 */
function wasSplit(entry: BudgetEntry | null): boolean {
  return entry !== null && entryParts(entry).some((part) => (part.split?.length ?? 0) > 1);
}

/**
 * Whether a bill's parts are as they were: the same categories at the same amounts, in order.
 *
 * @param was - The parts before.
 * @param now - The parts saved.
 * @returns True when nothing about them changed.
 */
function sameParts(
  was: readonly BudgetEntryPart[],
  now: readonly { readonly categoryId: string; readonly amount: bigint }[],
): boolean {
  return (
    was.length === now.length &&
    was.every(
      (part, index) =>
        part.categoryId === now[index]?.categoryId && BigInt(part.amount) === now[index].amount,
    )
  );
}

/**
 * A part's split control's starting value: its split as amounts, or nobody.
 *
 * @param split - Every adult's share of the part, as the payer reads it, or null.
 * @param meId - The payer.
 * @param money - The household's currency and locale.
 * @returns The value.
 */
function splitFrom(
  split: readonly BudgetSplitPart[] | null,
  meId: string,
  money: MoneyLocale,
): SplitValue {
  const others = (split ?? []).filter((part) => part.memberId !== meId);
  return {
    with: others.map((part) => part.memberId),
    mode: others.length === 0 ? "equal" : "amounts",
    entered: Object.fromEntries(
      others.map((part) => [part.memberId, amountFieldText(BigInt(part.amount), money)]),
    ),
  };
}
