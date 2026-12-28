// spend-draft.ts: quick add's row as data: the amount, the merchant chosen or searched for, the parts its proportions
// give, and the day; the "42.50 costco" shortcut, the merchant combobox's choices, and what Enter sends.

// BUD-9 (#1831), in place of reading a whole line (BUD-3's readQuickSpend). Pure, so the rules are tested apart from the
// row and run the same offline: only "New merchant…" needs the server.
import {
  matchMerchant,
  merchantNameOf,
  normalizePayee,
  readAmount,
  type BudgetCategoryKind,
  type BudgetMerchant,
  type BudgetSplitPart,
  type MoneyLocale,
  type NewBudgetEntryBody,
  type NewBudgetMerchantBody,
} from "@app/shared";
import {
  keptParts,
  lonePart,
  partMinor,
  partsFrom,
  partsProblem,
  proportionsOf,
  retotal,
  splitValueOf,
  type BillPart,
  type BillPartsProblem,
} from "./bill-parts";
import { splitOf } from "./split-control";

/** How the merchant came to be chosen: picked from the list, or the one the typed payee names or resembles. */
export type MerchantHow = "picked" | "alias" | "suggested";

/** Quick add's row. */
export interface SpendDraft {
  /** The amount as typed, arithmetic too. */
  readonly amount: string;
  /** The merchant field's text: what's searched for, or the chosen merchant's name. */
  readonly query: string;
  readonly merchantId: string | null;
  readonly how: MerchantHow | null;
  /** A new merchant to add with the transaction, by name; online only. */
  readonly newMerchant: string | null;
  /** The payee as typed, kept when the merchant was matched or suggested from it; null to take the merchant's name. */
  readonly payee: string | null;
  readonly parts: readonly BillPart[];
  /** True while the parts are the merchant's proportions, which go back to the row's start when it's cleared. */
  readonly fromMerchant: boolean;
  /** The category the row starts with: a Month row's own, or none. */
  readonly startCategoryId: string;
  /** The day, as an ISO date. */
  readonly date: string;
  /** The memo as typed, sent as the transaction's note; blank sends none (#1888). */
  readonly memo: string;
  /**
   * True for quick add under a category's transactions: a merchant chosen keeps the row in that category rather than
   * spreading it over the merchant's proportions, which changing the category or Split by category still can by hand
   * (#1888).
   */
  readonly keepsCategory: boolean;
}

/** One choice in the merchant combobox. */
export type MerchantOption =
  | {
      readonly kind: "merchant";
      readonly merchant: BudgetMerchant;
      /** Why it's listed: the typed text names it, resembles it, or ties with others for it; recent; or a search hit. */
      readonly why: "alias" | "suggested" | "tied" | "recent" | "search";
    }
  | { readonly kind: "new"; readonly name: string };

/** At most this many merchants are listed at once. */
export const MERCHANT_OPTIONS = 8;

/**
 * A row to start from.
 *
 * @param date - Its day.
 * @param key - The first part's key.
 * @param categoryId - The category it starts with, or none.
 * @param keepsCategory - True under a category's transactions, where a merchant chosen keeps that category.
 * @returns The row, empty.
 */
export function startSpend(
  date: string,
  key: string,
  categoryId = "",
  keepsCategory = false,
): SpendDraft {
  return {
    amount: "",
    query: "",
    merchantId: null,
    how: null,
    newMerchant: null,
    payee: null,
    parts: [lonePart(key, categoryId)],
    fromMerchant: false,
    startCategoryId: categoryId,
    date,
    memo: "",
    keepsCategory,
  };
}

/**
 * Reads "42.50 costco" typed into the amount: an amount (arithmetic too) and then words, which go to the merchant's
 * search. The words start at the first one holding a letter.
 *
 * @param text - The amount field.
 * @param money - The household's currency and locale.
 * @returns The amount's text and the words, or null when it isn't an amount followed by words.
 */
export function splitShortcut(
  text: string,
  money: MoneyLocale,
): { amount: string; words: string } | null {
  const tokens = text.trim().split(/\s+/u);
  const first = tokens.findIndex((token) => /\p{L}/u.test(token));
  if (first <= 0) return null;
  const amount = tokens.slice(0, first).join(" ");
  if (!readAmount(amount, money).ok) return null;
  return { amount, words: tokens.slice(first).join(" ") };
}

/**
 * The amount typed: the parts follow the new total, and "42.50 costco" moves its words into the merchant's search.
 *
 * @param draft - The row.
 * @param text - The amount field.
 * @param money - The household's currency and locale.
 * @returns The row, and whether words moved, which moves the focus to the merchant's field.
 */
export function withAmount(
  draft: SpendDraft,
  text: string,
  money: MoneyLocale,
): { draft: SpendDraft; moved: boolean } {
  const shortcut = splitShortcut(text, money);
  const amount = shortcut?.amount ?? text;
  const read = readAmount(amount, money);
  const searched = shortcut === null ? draft : withQuery(draft, shortcut.words, money);
  return {
    draft: {
      ...searched,
      amount,
      parts: retotal(searched.parts, read.ok ? read.minor : null, money),
    },
    moved: shortcut !== null,
  };
}

/**
 * The merchant field typed in: the merchant chosen before is let go, and parts it gave go back to the row's start.
 *
 * @param draft - The row.
 * @param text - The field.
 * @param money - The household's currency and locale.
 * @returns The row.
 */
export function withQuery(draft: SpendDraft, text: string, money: MoneyLocale): SpendDraft {
  const untouched = draft.parts.every((part) => !part.touched);
  const back = draft.fromMerchant && untouched;
  const [first] = draft.parts;
  return {
    ...draft,
    query: text,
    merchantId: null,
    how: null,
    newMerchant: null,
    payee: null,
    fromMerchant: back ? false : draft.fromMerchant,
    parts: back
      ? retotal(
          [lonePart(first?.key ?? "start", draft.startCategoryId)],
          totalOf(draft, money),
          money,
        )
      : draft.parts,
  };
}

/**
 * A merchant chosen: its name in the field, and its proportions as the parts unless the person has typed a part's
 * amount. A merchant matched or suggested from typed text keeps that text as the payee.
 *
 * @param draft - The row.
 * @param merchant - The merchant.
 * @param how - How it was chosen.
 * @param money - The household's currency and locale.
 * @param keyOf - A key for each new part.
 * @returns The row.
 */
export function withMerchant(
  draft: SpendDraft,
  merchant: BudgetMerchant,
  how: MerchantHow,
  money: MoneyLocale,
  keyOf: (index: number) => string,
): SpendDraft {
  const typed = draft.query.trim();
  // Under a category, the merchant names the transaction but leaves its category as it is (#1888).
  const fills =
    !draft.keepsCategory && merchant.parts.length > 0 && draft.parts.every((part) => !part.touched);
  return {
    ...draft,
    query: merchant.name,
    merchantId: merchant.id,
    how,
    newMerchant: null,
    payee: how !== "picked" && typed !== "" ? typed : null,
    fromMerchant: fills || draft.fromMerchant,
    parts: fills ? partsFrom(merchant.parts, totalOf(draft, money), money, keyOf) : draft.parts,
  };
}

/**
 * "New merchant…" chosen: a merchant by that name is added with the transaction, its proportions the parts' (online).
 *
 * @param draft - The row.
 * @param name - The new merchant's name.
 * @returns The row.
 */
export function withNewMerchant(draft: SpendDraft, name: string): SpendDraft {
  const typed = draft.query.trim();
  return {
    ...draft,
    query: name,
    merchantId: null,
    how: null,
    newMerchant: name,
    payee: typed === "" ? null : typed,
  };
}

/**
 * Before sending: a merchant the typed text names (an alias) or resembles (the suggestion) is taken as chosen, so
 * Enter from the amount files "42.50 costco" as Costco.
 *
 * @param draft - The row.
 * @param merchants - The household's merchants.
 * @param money - The household's currency and locale.
 * @param keyOf - A key for each new part.
 * @returns The row, with that merchant chosen; unchanged when one is chosen, a new one named, or nothing matches.
 */
export function resolveTyped(
  draft: SpendDraft,
  merchants: readonly BudgetMerchant[],
  money: MoneyLocale,
  keyOf: (index: number) => string,
): SpendDraft {
  if (draft.merchantId !== null || draft.newMerchant !== null || draft.query.trim() === "") {
    return draft;
  }
  const match = matchMerchant(merchants, draft.query, null);
  if (match.kind !== "alias" && match.kind !== "suggested") return draft;
  const merchant = merchants.find((candidate) => candidate.id === match.merchantId);
  return merchant === undefined ? draft : withMerchant(draft, merchant, match.kind, money, keyOf);
}

/**
 * The merchant combobox's choices for what's typed. Empty, the recent merchants come first, then the rest by name.
 * Typed, the merchant the text names or resembles leads (or those it ties between), then names holding the text,
 * recent ones first; then, online, "New merchant…" named from the text unless a merchant has that name.
 *
 * @param query - The field's text.
 * @param merchants - The household's merchants, archived ones left out here.
 * @param recent - Merchants' ids, the most recently used first.
 * @param online - Whether a new merchant can be added now.
 * @returns The choices, and the one Enter takes (null for none, so Enter adds without choosing).
 */
export function merchantOptions(
  query: string,
  merchants: readonly BudgetMerchant[],
  recent: readonly string[],
  online: boolean,
): { options: MerchantOption[]; highlight: number | null } {
  const live = merchants.filter((merchant) => !merchant.archived);
  const rank = (merchant: BudgetMerchant) => {
    const at = recent.indexOf(merchant.id);
    return at === -1 ? recent.length : at;
  };
  const byUse = (a: BudgetMerchant, b: BudgetMerchant) =>
    rank(a) - rank(b) || a.name.localeCompare(b.name);
  const typed = query.trim();
  if (typed === "") {
    const options = [...live].sort(byUse).slice(0, MERCHANT_OPTIONS);
    return {
      options: options.map((merchant) => ({
        kind: "merchant",
        merchant,
        why: recent.includes(merchant.id) ? "recent" : "search",
      })),
      highlight: null,
    };
  }
  const match = matchMerchant(live, typed, null);
  const lead =
    match.kind === "alias" || match.kind === "suggested"
      ? [match.merchantId]
      : match.kind === "tied"
        ? match.merchantIds
        : [];
  const why: "alias" | "suggested" | "tied" =
    match.kind === "alias" || match.kind === "suggested" ? match.kind : "tied";
  const folded = fold(typed);
  const found = live
    .filter((merchant) => !lead.includes(merchant.id) && fold(merchant.name).includes(folded))
    .sort(byUse);
  const leading = lead.flatMap((id) => live.filter((merchant) => merchant.id === id));
  const options: MerchantOption[] = [
    ...leading.map((merchant) => ({ kind: "merchant" as const, merchant, why })),
    ...found.map((merchant) => ({ kind: "merchant" as const, merchant, why: "search" as const })),
  ].slice(0, MERCHANT_OPTIONS);
  const named = live.some((merchant) => fold(merchant.name) === folded);
  if (online && !named) {
    options.push({ kind: "new", name: merchantNameOf(normalizePayee(typed)) || typed });
  }
  return { options, highlight: options[0]?.kind === "merchant" ? 0 : null };
}

/** What Enter sends: the transaction, and a new merchant to add first; or why it can't be sent. */
export type SpendRequest =
  | { readonly problem: "amount" | BillPartsProblem }
  | {
      readonly entry: NewBudgetEntryBody & { readonly id: string };
      /** Added before the transaction, which then names it. */
      readonly merchant: NewBudgetMerchantBody | null;
    };

/**
 * What Enter sends for the row (after {@link resolveTyped}): the total, the day, the payee, the merchant, and the parts,
 * the shorthand of one category for a lone part, each spending part split by the adult's own split for the merchant.
 * A merchant suggested from the typed payee, or a new one, learns it as an alias. Offline, a new merchant isn't added
 * and its name is only the payee.
 *
 * @param draft - The row.
 * @param context - What it's sent with.
 * @param context.id - The transaction's id, minted in the browser.
 * @param context.payerId - The signed-in adult, who pays.
 * @param context.merchants - The household's merchants.
 * @param context.kindOf - A category's kind.
 * @param context.money - The household's currency and locale.
 * @param context.online - Whether a new merchant can be added now.
 * @returns The request, or the first problem.
 */
export function spendRequest(
  draft: SpendDraft,
  context: {
    readonly id: string;
    readonly payerId: string;
    readonly merchants: readonly BudgetMerchant[];
    readonly kindOf: (categoryId: string) => BudgetCategoryKind | undefined;
    readonly money: MoneyLocale;
    readonly online: boolean;
  },
): SpendRequest {
  const { money } = context;
  const total = totalOf(draft, money);
  if (total === null || total === 0n) return { problem: "amount" };
  const problem = partsProblem(draft.parts, total, context.kindOf, money);
  if (problem !== null) return { problem };
  const merchant = context.merchants.find((candidate) => candidate.id === draft.merchantId);
  const preference = splitValueOf(merchant?.split ?? null);
  const parts = keptParts(draft.parts, money).map((part) => {
    const amount = partMinor(part, money) ?? 0n;
    // Income is never split (BUD-4); a split that doesn't hold leaves the whole the payer's.
    const worked =
      context.kindOf(part.categoryId) === "expense"
        ? splitOf(amount, context.payerId, preference, money)
        : null;
    const split: BudgetSplitPart[] | undefined =
      worked?.valid === true
        ? worked.parts.map((share) => ({ memberId: share.memberId, amount: Number(share.amount) }))
        : undefined;
    return { categoryId: part.categoryId, amount, split };
  });
  const adding = draft.newMerchant !== null && context.online ? draft.newMerchant : null;
  const typed = draft.query.trim();
  const payee = draft.payee ?? merchant?.name ?? draft.newMerchant ?? (typed === "" ? null : typed);
  const [only] = parts;
  const filed =
    parts.length === 1 && only !== undefined
      ? { categoryId: only.categoryId, ...(only.split === undefined ? {} : { split: only.split }) }
      : {
          parts: parts.map((part) => ({
            categoryId: part.categoryId,
            amount: Number(part.amount),
            ...(part.split === undefined ? {} : { split: part.split }),
          })),
        };
  return {
    entry: {
      id: context.id,
      date: draft.date,
      amount: Number(total),
      payee,
      note: memoNote(draft.memo),
      merchantId: merchant?.id ?? null,
      ...(draft.how === "suggested" || adding !== null ? { learnAlias: true } : {}),
      ...filed,
    },
    merchant:
      adding !== null
        ? {
            name: adding,
            patterns: [],
            parts: proportionsOf(parts),
          }
        : null,
  };
}

/**
 * The memo as a transaction's note: trimmed, at most what a note holds, and none when blank.
 *
 * @param memo - The memo as typed.
 * @returns The note, or null.
 */
export function memoNote(memo: string): string | null {
  const trimmed = memo.trim().slice(0, 1000).trim();
  return trimmed === "" ? null : trimmed;
}

/**
 * The row's total.
 *
 * @param draft - The row.
 * @param money - The household's currency and locale.
 * @returns Its minor units, or null while the amount doesn't read.
 */
export function totalOf(draft: SpendDraft, money: MoneyLocale): bigint | null {
  const read = readAmount(draft.amount, money);
  return read.ok ? read.minor : null;
}

/**
 * Text folded for searching: accents and case set aside.
 *
 * @param text - The text.
 * @returns It folded.
 */
function fold(text: string): string {
  return text.normalize("NFKD").replace(/\p{M}/gu, "").toLocaleLowerCase();
}
