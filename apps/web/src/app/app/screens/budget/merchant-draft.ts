// merchant-draft.ts: a merchant as the Merchants page's dialog edits it: its name, one typed pattern, one category,
// and the viewer's own split; checked, and turned into the API's bodies.

// BUD-9 (#1827, #1830). The dialog edits a merchant's name, one typed pattern, its proportions across categories, and
// the viewer's split. Its other typed patterns (an exact text the demo typed) are kept as they are, and its learned
// aliases are never sent: the page forgets one of the viewer's own on its own.

import type {
  BudgetAliasKind,
  BudgetMerchant,
  BudgetMerchantPatch,
  BudgetMerchantPattern,
  BudgetMerchantSplit,
  NewBudgetMerchantBody,
} from "@app/shared";
import {
  partsOfRows,
  proportionsProblem,
  rowsOf,
  type ProportionRow,
  type ProportionsDraftProblem,
} from "@/components/budget/proportions-draft";

/** How a merchant splits a bill: not at all, equally, or by each other adult's percentage. */
export type MerchantSplitMode = "none" | "equal" | "percent";

/** The kinds of pattern the dialog types. */
export type TypedKind = Exclude<BudgetAliasKind, "exact">;

/** The dialog's fields. */
export interface MerchantDraft {
  readonly name: string;
  readonly matchType: TypedKind;
  /** The words or pattern; empty for none. */
  readonly pattern: string;
  /** Its proportions as rows: none for a merchant that only groups, one category at 100%, or several. */
  readonly rows: readonly ProportionRow[];
  readonly splitMode: MerchantSplitMode;
  /** The other adults it's split with. */
  readonly others: readonly string[];
  /** Each other adult's percentage as typed, for `percent`. */
  readonly percents: Readonly<Record<string, string>>;
}

/** The fields the dialog marks before it sends. */
export interface MerchantProblems {
  readonly name: boolean;
  readonly proportions: ProportionsDraftProblem | null;
  readonly others: boolean;
  readonly percents: boolean;
}

/**
 * The typed pattern the dialog edits: the merchant's first `contains` or `regex` alias that wasn't learned.
 *
 * @param merchant - The merchant.
 * @returns The alias, or undefined for none.
 */
export function editedPattern(merchant: BudgetMerchant | undefined) {
  return merchant?.aliases.find((alias) => !alias.learned && alias.kind !== "exact");
}

/**
 * The dialog's fields for a merchant, or for a new one.
 *
 * @param merchant - The merchant, or undefined for a new one.
 * @param words - A new merchant's starting words, such as an imported line's payee.
 * @returns The draft.
 */
export function draftOf(merchant: BudgetMerchant | undefined, words = ""): MerchantDraft {
  const split = merchant?.split ?? null;
  const pattern = editedPattern(merchant);
  return {
    name: merchant?.name ?? merchantNameFor(words),
    matchType: pattern?.kind === "regex" ? "regex" : "contains",
    pattern: pattern?.pattern ?? words,
    rows: rowsOf(merchant?.parts ?? []),
    splitMode: split?.mode ?? "none",
    others: split?.others.map((other) => other.memberId) ?? [],
    percents: Object.fromEntries(
      (split?.others ?? []).map((other) => [other.memberId, String(other.percent ?? "")]),
    ),
  };
}

/**
 * A percentage as typed, with a comma or a point.
 *
 * @param text - The field.
 * @returns The number, or null when it isn't one from 0 to 100.
 */
function percentOf(text: string | undefined): number | null {
  const value = Number((text ?? "").trim().replace(",", "."));
  return (text ?? "").trim() === "" || !Number.isFinite(value) || value < 0 || value > 100
    ? null
    : value;
}

/**
 * What stops the draft from being sent.
 *
 * @param draft - The draft.
 * @param kindOf - Each category's kind, for proportions of one kind.
 * @returns Each field's problem: no name, proportions that don't hold, a split with nobody, or split percentages that
 *   don't read or come to more than 100.
 */
export function merchantProblems(
  draft: MerchantDraft,
  kindOf: (categoryId: string) => string | undefined = () => "expense",
): MerchantProblems {
  const percents = draft.others.map((memberId) => percentOf(draft.percents[memberId]));
  return {
    name: draft.name.trim() === "",
    proportions: proportionsProblem(draft.rows, kindOf),
    others: draft.splitMode !== "none" && draft.others.length === 0,
    percents:
      draft.splitMode === "percent" &&
      (percents.includes(null) ||
        percents.reduce<number>((total, value) => total + (value ?? 0), 0) > 100),
  };
}

/**
 * The split a draft sends.
 *
 * @param draft - The draft.
 * @returns The split, or null for none.
 */
export function splitOf(draft: MerchantDraft): BudgetMerchantSplit | null {
  if (draft.splitMode === "none") return null;
  return {
    mode: draft.splitMode,
    others: draft.others.map((memberId) =>
      draft.splitMode === "percent"
        ? { memberId, percent: percentOf(draft.percents[memberId]) ?? 0 }
        : { memberId },
    ),
  };
}

/**
 * The typed patterns a draft leaves the merchant with: its other typed ones as they are, then the one edited.
 *
 * @param draft - The draft.
 * @param merchant - The merchant, or undefined for a new one.
 * @returns The patterns.
 */
function patternsOf(draft: MerchantDraft, merchant: BudgetMerchant | undefined) {
  const edited = editedPattern(merchant);
  const kept: BudgetMerchantPattern[] = (merchant?.aliases ?? [])
    .filter((alias) => !alias.learned && alias.id !== edited?.id)
    .map((alias) => ({ kind: alias.kind, pattern: alias.pattern }));
  const pattern = draft.pattern.trim();
  return pattern === "" ? kept : [...kept, { kind: draft.matchType, pattern }];
}

/**
 * The body adding a merchant, for a draft without problems.
 *
 * @param draft - The draft.
 * @returns POST /budget/merchants' body.
 */
export function newMerchantBody(draft: MerchantDraft): NewBudgetMerchantBody {
  return {
    name: draft.name.trim(),
    patterns: patternsOf(draft, undefined),
    parts: partsOfRows(draft.rows),
    split: splitOf(draft),
  };
}

/**
 * The body changing a merchant, for a draft without problems: its name, typed patterns, and proportions.
 *
 * @param draft - The draft.
 * @param merchant - The merchant.
 * @returns PATCH /budget/merchants/:id's body.
 */
export function merchantPatch(draft: MerchantDraft, merchant: BudgetMerchant): BudgetMerchantPatch {
  return {
    name: draft.name.trim(),
    patterns: patternsOf(draft, merchant),
    parts: partsOfRows(draft.rows),
  };
}

/**
 * The words a merchant offered from an imported transaction starts with: its payee's first two words without digits,
 * so "TESCO STORES 2041" offers "TESCO STORES" and the next branch's lines match too (#1606).
 *
 * @param payee - The transaction's payee.
 * @returns The words, or "" for a payee with none.
 */
export function payeeWordsFor(payee: string): string {
  const words = payee
    .trim()
    .split(/\s+/)
    .map((word) => word.replace(/^[^\p{L}\p{N}*]+|[^\p{L}\p{N}]+$/gu, ""));
  const leading: string[] = [];
  for (const word of words) {
    if (word === "" || /\d/.test(word) || leading.length === 2) break;
    leading.push(word);
  }
  return leading.join(" ");
}

/**
 * A merchant's name from a payee's words: each word capitalized, so "TESCO STORES" is "Tesco Stores".
 *
 * @param words - The words.
 * @returns The name.
 */
export function merchantNameFor(words: string): string {
  return words
    .trim()
    .split(/\s+/)
    .filter((word) => word !== "")
    .map((word) => word.charAt(0).toLocaleUpperCase() + word.slice(1).toLocaleLowerCase())
    .join(" ");
}
