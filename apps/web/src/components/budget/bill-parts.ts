// bill-parts.ts: a bill's parts by category as quick add and the editor edit them: filled from a merchant's
// proportions, kept adding up to the total as any part changes, checked, and turned back into proportions.

// BUD-9 (#1831). A part the person typed is "touched" and keeps its amount; the difference any change makes goes to the
// last part not touched, so the parts keep adding up to the total until every part is the person's own.
import {
  amountFieldText,
  proportionAmounts,
  readAmount,
  type BudgetCategoryKind,
  type BudgetMerchantSplit,
  type MoneyLocale,
} from "@app/shared";
import type { SplitValue } from "./split-control";

/** One part of a bill as it's edited. */
export interface BillPart {
  /** Steady across edits, for the row's key. */
  readonly key: string;
  /** Empty until chosen. */
  readonly categoryId: string;
  /** The amount as typed or worked out, in the locale's separators; empty for none yet. */
  readonly text: string;
  /** True once the person typed this part's amount, which then stays as typed. */
  readonly touched: boolean;
  /** Its share of a total nobody has touched, in basis points: the merchant's proportion, 10,000 for a lone part. */
  readonly weight: number;
}

/** What stops a bill's parts from being sent. */
export type BillPartsProblem = "category" | "part_amount" | "mixed_kinds" | "total";

/**
 * A part's amount.
 *
 * @param part - The part.
 * @param money - The household's currency and locale.
 * @returns Its minor units, or null while its text doesn't read.
 */
export function partMinor(part: BillPart, money: MoneyLocale): bigint | null {
  if (part.text.trim() === "") return 0n;
  const read = readAmount(part.text, money);
  return read.ok ? read.minor : null;
}

/**
 * One part for a whole bill: a lone category (the category quick add was opened from, or none yet).
 *
 * @param key - The part's key.
 * @param categoryId - Its category, or empty.
 * @returns The part, following the total.
 */
export function lonePart(key: string, categoryId = ""): BillPart {
  return { key, categoryId, text: "", touched: false, weight: 10_000 };
}

/**
 * A merchant's proportions as a bill's parts, each worked out from the total (`proportionAmounts`: cut toward zero, the
 * odd cents in the largest part).
 *
 * @param proportions - The categories and their basis points, adding up to 10,000.
 * @param total - The bill's total, or null while it doesn't read.
 * @param money - The household's currency and locale.
 * @param keyOf - A key for the part at each place.
 * @returns The parts, untouched.
 */
export function partsFrom(
  proportions: readonly { readonly categoryId: string; readonly share: number }[],
  total: bigint | null,
  money: MoneyLocale,
  keyOf: (index: number) => string,
): BillPart[] {
  const parts = proportions.map((part, index) => ({
    key: keyOf(index),
    categoryId: part.categoryId,
    text: "",
    touched: false,
    weight: part.share,
  }));
  return retotal(parts, total, money);
}

/**
 * The parts after the total changed: worked out again by their weights while nobody has touched one, else the
 * difference going to the last part not touched.
 *
 * @param parts - The parts.
 * @param total - The new total, or null while it doesn't read, which changes nothing.
 * @param money - The household's currency and locale.
 * @returns The parts.
 */
export function retotal(
  parts: readonly BillPart[],
  total: bigint | null,
  money: MoneyLocale,
): BillPart[] {
  if (total === null) return [...parts];
  const weights = parts.reduce((sum, part) => sum + part.weight, 0);
  if (parts.every((part) => !part.touched) && weights === 10_000) {
    const amounts = proportionAmounts(
      Number(total),
      parts.map((part) => ({ categoryId: part.key, share: part.weight })),
    );
    return parts.map((part, index) => ({
      ...part,
      text: textOf(BigInt(amounts[index]?.amount ?? 0), money),
    }));
  }
  return absorb(parts, total, money);
}

/**
 * A part's amount typed: kept as typed, the difference going to the last part not touched.
 *
 * @param parts - The parts.
 * @param key - The part typed in.
 * @param text - What was typed.
 * @param total - The bill's total, or null.
 * @param money - The household's currency and locale.
 * @returns The parts.
 */
export function typePart(
  parts: readonly BillPart[],
  key: string,
  text: string,
  total: bigint | null,
  money: MoneyLocale,
): BillPart[] {
  const typed = parts.map((part) => (part.key === key ? { ...part, text, touched: true } : part));
  const read = readAmount(text, money);
  return total === null || !read.ok ? typed : absorb(typed, total, money);
}

/**
 * A part's category chosen.
 *
 * @param parts - The parts.
 * @param key - The part.
 * @param categoryId - The category.
 * @returns The parts.
 */
export function choosePartCategory(
  parts: readonly BillPart[],
  key: string,
  categoryId: string,
): BillPart[] {
  return parts.map((part) => (part.key === key ? { ...part, categoryId } : part));
}

/**
 * "Split by category": another part, empty, at the end.
 *
 * @param parts - The parts.
 * @param key - The new part's key.
 * @returns The parts.
 */
export function addPart(parts: readonly BillPart[], key: string): BillPart[] {
  return [...parts, { key, categoryId: "", text: "", touched: false, weight: 0 }];
}

/**
 * A part taken off: its amount goes to the last part not touched, or the last part; a lone part left follows the total.
 *
 * @param parts - The parts.
 * @param key - The part.
 * @param total - The bill's total, or null.
 * @param money - The household's currency and locale.
 * @returns The parts.
 */
export function removePart(
  parts: readonly BillPart[],
  key: string,
  total: bigint | null,
  money: MoneyLocale,
): BillPart[] {
  const rest = parts.filter((part) => part.key !== key);
  const [only] = rest;
  if (rest.length === 1 && only !== undefined) {
    return retotal([{ ...only, touched: false, weight: 10_000 }], total, money);
  }
  if (total === null) return rest;
  if (rest.some((part) => !part.touched)) return absorb(rest, total, money);
  return absorb(
    rest.map((part, index) => (index === rest.length - 1 ? { ...part, touched: false } : part)),
    total,
    money,
  );
}

/**
 * How much of the total no part holds: below zero when the parts come to more.
 *
 * @param parts - The parts.
 * @param total - The bill's total.
 * @param money - The household's currency and locale.
 * @returns The minor units left, unreadable parts counting as nothing.
 */
export function partsLeft(parts: readonly BillPart[], total: bigint, money: MoneyLocale): bigint {
  return parts.reduce((left, part) => left - (partMinor(part, money) ?? 0n), total);
}

/**
 * The parts a bill is sent with: those with a category or an amount, an empty row added by hand and never used left
 * out, as is a part that works out to nothing, which moves no money.
 *
 * @param parts - The parts.
 * @param money - The household's currency and locale.
 * @returns The parts kept.
 */
export function keptParts(parts: readonly BillPart[], money: MoneyLocale): BillPart[] {
  return parts.filter((part) => partMinor(part, money) !== 0n);
}

/**
 * The first thing stopping the parts from being sent: a part without a category, an amount that doesn't read, spending
 * beside income, or parts not adding up to the total.
 *
 * @param parts - The parts.
 * @param total - The bill's total.
 * @param kindOf - A category's kind.
 * @param money - The household's currency and locale.
 * @returns The problem, or null when they can be sent.
 */
export function partsProblem(
  parts: readonly BillPart[],
  total: bigint,
  kindOf: (categoryId: string) => BudgetCategoryKind | undefined,
  money: MoneyLocale,
): BillPartsProblem | null {
  const kept = keptParts(parts, money);
  if (parts.some((part) => partMinor(part, money) === null)) return "part_amount";
  if (kept.length === 0 || kept.some((part) => kindOf(part.categoryId) === undefined)) {
    return "category";
  }
  if (new Set(kept.map((part) => kindOf(part.categoryId))).size > 1) return "mixed_kinds";
  if (partsLeft(kept, total, money) !== 0n) return "total";
  return null;
}

/**
 * Amounts as proportions, for a merchant (a new one, or the refile offer): each its share of their sum in basis points,
 * cut toward zero, the basis points left over going to the largest, so they add up to 10,000.
 *
 * @param parts - The categories and amounts, all one sign.
 * @returns The proportions, in the same order; none when the amounts add up to nothing.
 */
export function proportionsOf(
  parts: readonly { readonly categoryId: string; readonly amount: bigint }[],
): { categoryId: string; share: number }[] {
  const sum = parts.reduce((total, part) => total + part.amount, 0n);
  if (sum === 0n) return [];
  const shares = parts.map((part) => ({
    categoryId: part.categoryId,
    share: Number((part.amount * 10_000n) / sum),
  }));
  let largest = 0;
  for (const [index, part] of parts.entries()) {
    const best = parts[largest]?.amount ?? 0n;
    if ((part.amount < 0n ? -part.amount : part.amount) > (best < 0n ? -best : best)) {
      largest = index;
    }
  }
  const into = shares[largest];
  if (into !== undefined) {
    into.share += 10_000 - shares.reduce((sum2, part) => sum2 + part.share, 0);
  }
  return shares;
}

/**
 * Whether proportions are a merchant's own, in any order.
 *
 * @param a - Some proportions.
 * @param b - The others.
 * @returns True for the same categories at the same shares.
 */
export function sameProportions(
  a: readonly { readonly categoryId: string; readonly share: number }[],
  b: readonly { readonly categoryId: string; readonly share: number }[],
): boolean {
  const key = (list: typeof a) =>
    list
      .map((part) => `${part.categoryId}:${String(part.share)}`)
      .sort()
      .join(",");
  return key(a) === key(b);
}

/**
 * An adult's own split for a merchant as the split control's value, applied to each part of a new bill from it.
 *
 * @param split - Their split, or null for none.
 * @returns The value; nobody for none.
 */
export function splitValueOf(split: BudgetMerchantSplit | null): SplitValue {
  if (split === null) return { with: [], mode: "equal", entered: {} };
  return {
    with: split.others.map((other) => other.memberId),
    mode: split.mode,
    entered: Object.fromEntries(
      split.others.map((other) => [other.memberId, String(other.percent ?? 0)]),
    ),
  };
}

/**
 * A worked-out amount as its field shows it.
 *
 * @param minor - The amount.
 * @param money - The household's currency and locale.
 * @returns The text.
 */
function textOf(minor: bigint, money: MoneyLocale): string {
  return amountFieldText(minor, money);
}

/**
 * The difference between the total and the parts, put into the last part not touched.
 *
 * @param parts - The parts.
 * @param total - The total.
 * @param money - The household's currency and locale.
 * @returns The parts; unchanged when every part is touched.
 */
function absorb(parts: readonly BillPart[], total: bigint, money: MoneyLocale): BillPart[] {
  const target = parts.findLastIndex((part) => !part.touched);
  if (target === -1) return [...parts];
  const others = parts.reduce(
    (sum, part, index) => (index === target ? sum : sum + (partMinor(part, money) ?? 0n)),
    0n,
  );
  return parts.map((part, index) =>
    index === target ? { ...part, text: textOf(total - others, money) } : part,
  );
}
