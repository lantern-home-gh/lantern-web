// receipt-suggestions.ts: what a receipt read for a transaction already there says that the editor's form doesn't, as
// suggestions to use or skip, how using one changes the form, and a chosen file's kind judged by its first bytes.

// BUD-8 (#2040, docs/decisions/2037-receipt-for-a-transaction.md). Pure, so the rules are tested without the editor.

import {
  amountFieldText,
  readAmount,
  spendingParts,
  type BudgetMerchant,
  type MoneyLocale,
  type SpendingProposal,
} from "@app/shared";
import { keptParts, partMinor, retotal, type BillPart } from "@/components/budget/bill-parts";
import { withMerchant, type SpendDraft } from "@/components/budget/spend-draft";

/** One thing the receipt says that the form doesn't. */
export type ReceiptSuggestion =
  | { readonly kind: "amount"; readonly amount: bigint }
  | { readonly kind: "merchant"; readonly merchantId: string }
  | { readonly kind: "payee"; readonly payee: string }
  | { readonly kind: "date"; readonly date: string }
  | {
      readonly kind: "parts";
      readonly parts: readonly { readonly categoryId: string; readonly amount: bigint }[];
    };

/** The editor's form, as far as a receipt can speak to it. */
export interface ReceiptForm {
  readonly bill: SpendDraft;
  readonly payee: string;
}

/**
 * The receipt's values that differ from the form's, in the form's order: the amount, the merchant, the payee, the day,
 * and the categories with their amounts. Categories are offered only when the read matched every one, and a payee only
 * when it isn't the form's ignoring case and spaces at its ends.
 *
 * @param spending - What the AI read from the receipt.
 * @param form - The form as it stands.
 * @param money - The household's currency and locale.
 * @returns The suggestions, none when the receipt agrees with the form.
 */
export function receiptSuggestions(
  spending: SpendingProposal,
  form: ReceiptForm,
  money: MoneyLocale,
): ReceiptSuggestion[] {
  const out: ReceiptSuggestion[] = [];
  const amount = BigInt(spending.amount);
  const total = billTotal(form.bill, money);
  if (total !== amount) out.push({ kind: "amount", amount });
  const merchantId = spending.merchantId ?? null;
  if (merchantId !== null && merchantId !== form.bill.merchantId) {
    out.push({ kind: "merchant", merchantId });
  }
  const payee = spending.payee?.trim() ?? "";
  if (payee !== "" && payee.toLowerCase() !== form.payee.trim().toLowerCase()) {
    out.push({ kind: "payee", payee });
  }
  const date = spending.date.toString();
  if (date !== form.bill.date) out.push({ kind: "date", date });
  const read = spendingParts(spending);
  const matched = read.flatMap((part) =>
    part.categoryId === null ? [] : [{ categoryId: part.categoryId, amount: BigInt(part.amount) }],
  );
  if (matched.length === read.length && !sameParts(matched, formParts(form.bill, money))) {
    out.push({ kind: "parts", parts: matched });
  }
  return out;
}

/**
 * The form after using one suggestion. The categories bring the receipt's amount with them, so their parts add up to
 * the total; a part keeps its key, and so its split, where its category was already in the form. A new amount alone
 * spreads over the parts as typing it would (retotal).
 *
 * @param form - The form as it stands.
 * @param suggestion - The suggestion used.
 * @param context - What the form is worked out with.
 * @param context.money - The household's currency and locale.
 * @param context.merchants - The household's merchants, to choose the one suggested.
 * @param context.newKey - A key for a new part.
 * @returns The form with it used.
 */
export function applySuggestion(
  form: ReceiptForm,
  suggestion: ReceiptSuggestion,
  context: {
    readonly money: MoneyLocale;
    readonly merchants: readonly BudgetMerchant[];
    readonly newKey: () => string;
  },
): ReceiptForm {
  const { bill } = form;
  const { money } = context;
  switch (suggestion.kind) {
    case "amount":
      return {
        ...form,
        bill: {
          ...bill,
          amount: amountFieldText(suggestion.amount, money),
          parts: retotal(bill.parts, suggestion.amount, money),
        },
      };
    case "merchant": {
      const merchant = context.merchants.find((one) => one.id === suggestion.merchantId);
      if (merchant === undefined) return form;
      // A saved transaction keeps its parts whatever its merchant becomes, as choosing one in the editor does.
      const next = withMerchant(bill, merchant, "picked", money, context.newKey);
      return { ...form, bill: { ...next, parts: bill.parts, fromMerchant: false } };
    }
    case "payee":
      return { ...form, payee: suggestion.payee };
    case "date":
      return { ...form, bill: { ...bill, date: suggestion.date } };
    case "parts": {
      const total = suggestion.parts.reduce((sum, part) => sum + part.amount, 0n);
      const parts: BillPart[] = suggestion.parts.map((part) => ({
        key: bill.parts.find((had) => had.categoryId === part.categoryId)?.key ?? context.newKey(),
        categoryId: part.categoryId,
        text: amountFieldText(part.amount, money),
        // Typed, as the receipt gives each part's own amount, so a later change of total leaves them be.
        touched: true,
        weight: total === 0n ? 0 : Number((part.amount * 10_000n) / total),
      }));
      return { ...form, bill: { ...bill, amount: amountFieldText(total, money), parts } };
    }
  }
}

/** A chosen file's type, judged by its first bytes as the server judges it: a PDF or a photo the AI reads. */
export type ReceiptFileType =
  "application/pdf" | "image/jpeg" | "image/png" | "image/webp" | "image/gif";

/**
 * A chosen file's type by its first bytes, never by the name or type the browser gave it, so the file previewed in the
 * editor is only ever drawn as a PDF or an image (the server judges it again).
 *
 * @param bytes - The file's first 12 bytes or more.
 * @returns Its type, or null for anything else.
 */
export function receiptFileType(bytes: Uint8Array): ReceiptFileType | null {
  const at = (prefix: readonly number[], offset = 0) =>
    prefix.every((byte, index) => bytes[offset + index] === byte);
  if (at([0x25, 0x50, 0x44, 0x46, 0x2d])) return "application/pdf";
  if (at([0xff, 0xd8, 0xff])) return "image/jpeg";
  if (at([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "image/png";
  if (at([0x52, 0x49, 0x46, 0x46]) && at([0x57, 0x45, 0x42, 0x50], 8)) return "image/webp";
  if (at([0x47, 0x49, 0x46, 0x38])) return "image/gif";
  return null;
}

/**
 * The form's total as its amount field reads, null while it doesn't.
 *
 * @param bill - The form's bill.
 * @param money - The household's currency and locale.
 * @returns The total in minor units, or null.
 */
function billTotal(bill: SpendDraft, money: MoneyLocale): bigint | null {
  const read = readAmount(bill.amount, money);
  return read.ok ? read.minor : null;
}

/**
 * The form's categories with their amounts, as the editor shows them: a part nobody typed in worked out from the total
 * (retotal), and parts of nothing left out.
 *
 * @param bill - The form's bill.
 * @param money - The household's currency and locale.
 * @returns Each part's category and amount.
 */
export function formParts(
  bill: SpendDraft,
  money: MoneyLocale,
): { readonly categoryId: string; readonly amount: bigint }[] {
  return keptParts(retotal(bill.parts, billTotal(bill, money), money), money).map((part) => ({
    categoryId: part.categoryId,
    amount: partMinor(part, money) ?? 0n,
  }));
}

/**
 * Whether the receipt's categories and amounts are the form's, in any order.
 *
 * @param read - The receipt's parts, every one with its category.
 * @param ours - The form's parts (formParts).
 * @returns True when they're the same.
 */
function sameParts(
  read: readonly { readonly categoryId: string; readonly amount: bigint }[],
  ours: readonly { readonly categoryId: string; readonly amount: bigint }[],
): boolean {
  const key = (part: { readonly categoryId: string; readonly amount: bigint }) =>
    `${part.categoryId}:${String(part.amount)}`;
  const theirs = read.map(key).sort();
  const mine = ours.map(key).sort();
  return theirs.length === mine.length && theirs.every((one, index) => one === mine[index]);
}
