// merchant-match.ts: a payee's text normalized and matched to one of the household's merchants, pure, so the server and
// the browser (offline too) agree: an alias files it, a resemblance is only suggested, and no match suggests a name.

// docs/decisions/1826-merchants.md, "Matching". A regular expression is RE2's on the server alone: a caller without a
// compiler (the browser) passes none, and its regex aliases match nothing there.

import { titleContains } from "../api/member-rules";

/** A card terminal's prefix a bank writes before the shop, dropped from the start (decision 1826, step 2). */
const TERMINAL_PREFIX = /^(?:sqsp|sq|tst|paypal|pp|sumup|zettle_?|izettle|sp|ctlp|google)\s*\*\s*/u;

/** US states and Canadian provinces by their codes, which a bank writes after the town (step 5). */
const REGION_CODES = new Set(
  (
    "al ak az ar ca co ct de fl ga hi id il in ia ks ky la me md ma mi mn ms mo mt ne nv nh nj nm ny nc nd oh ok " +
    "or pa ri sc sd tn tx ut vt va wa wv wi wy dc ab bc mb nb nl ns nt nu on pe qc sk yt"
  ).split(" "),
);

/** The fewest letters a text keeps to name a merchant, or be learned as an alias. */
export const MIN_ALIAS_LETTERS = 3;

/** A first word shorter than this is too common to suggest a merchant by. */
const FIRST_WORD_LETTERS = 4;

/**
 * A payee as merchants compare it (decision 1826, "Matching"): accents dropped and lowercase; a card terminal's prefix
 * off; punctuation to spaces; every word holding a digit dropped (store numbers, "#123", "WHSE 0456", references); a
 * trailing US state or Canadian province code dropped where words come before it; spaces closed. Towns aren't
 * recognized by name: an alias learned with one matches it from then on.
 *
 * @param text - The payee as the bank, the receipt, or the person wrote it.
 * @returns Its normalized text, possibly empty.
 */
export function normalizePayee(text: string): string {
  const folded = text
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .trim()
    .replace(TERMINAL_PREFIX, "");
  const words = folded
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .split(/\s+/)
    .filter((word) => word !== "" && !/\p{N}/u.test(word));
  const last = words.at(-1);
  if (words.length > 1 && last !== undefined && REGION_CODES.has(last)) words.pop();
  return words.join(" ");
}

/**
 * How many letters a text holds.
 *
 * @param text - The text.
 * @returns Its letters.
 */
function letters(text: string): number {
  return text.match(/\p{L}/gu)?.length ?? 0;
}

/**
 * Whether a normalized text may be kept as a learned alias: it has at least {@link MIN_ALIAS_LETTERS} letters.
 *
 * @param key - The normalized text.
 * @returns True when it's long enough.
 */
export function learnable(key: string): boolean {
  return letters(key) >= MIN_ALIAS_LETTERS;
}

/**
 * A merchant's name from a payee's normalized text, each word capitalized: "costco whse bristol" names "Costco Whse
 * Bristol".
 *
 * @param key - The normalized text.
 * @returns The name.
 */
export function merchantNameOf(key: string): string {
  return key
    .split(" ")
    .filter((word) => word !== "")
    .map((word) => word.charAt(0).toLocaleUpperCase() + word.slice(1))
    .join(" ");
}

/** A merchant as matching reads it: its name and aliases. */
export interface MatchableMerchant {
  readonly id: string;
  readonly name: string;
  /** Archived merchants match nothing. */
  readonly archived?: boolean;
  readonly aliases: readonly {
    readonly kind: "exact" | "contains" | "regex";
    readonly pattern: string;
    /** Breaks ties between patterns of one length, lower first; 0 where the reader doesn't know it. */
    readonly rank?: number;
  }[];
}

/** What a payee's text matches. */
export type MerchantMatch =
  /** An alias names the merchant: the line or bill is filed with it without asking. */
  | { readonly kind: "alias"; readonly merchantId: string }
  /** No alias, but it resembles one merchant, which is only suggested. */
  | { readonly kind: "suggested"; readonly merchantId: string }
  /** It resembles several equally: none is suggested, and these lead the choice. */
  | { readonly kind: "tied"; readonly merchantIds: readonly string[] }
  /** Nothing: a new merchant could be named from the text. */
  | { readonly kind: "new"; readonly name: string }
  /** Nothing, and too little text to name one. */
  | { readonly kind: "none" };

/**
 * The merchant a payee names (decision 1826): an exact alias for its normalized text; else the pattern aliases that
 * match its payee and note together, the longest pattern first, then the lower rank; else a resemblance, a merchant
 * whose normalized name the normalized payee starts with word for word, or which shares its first word (four letters
 * or more) with one of its exact aliases, the longest name winning and a tie suggesting none; else a new merchant's
 * name.
 *
 * @param merchants - The household's merchants, archived ones skipped.
 * @param payee - The payee as written.
 * @param note - The memo, which a pattern also reads, or null.
 * @param compileRegex - Compiles a `regex` alias (RE2, on the server); without one, regex aliases match nothing.
 * @returns The match.
 */
export function matchMerchant(
  merchants: readonly MatchableMerchant[],
  payee: string | null,
  note: string | null = null,
  compileRegex?: (pattern: string) => (text: string) => boolean,
): MerchantMatch {
  const live = merchants.filter((merchant) => merchant.archived !== true);
  const key = normalizePayee(payee ?? "");
  if (key !== "") {
    for (const merchant of live) {
      if (merchant.aliases.some((alias) => alias.kind === "exact" && alias.pattern === key)) {
        return { kind: "alias", merchantId: merchant.id };
      }
    }
  }
  const text = [payee, note].filter((part) => part !== null && part !== "").join(" ");
  let best: { merchantId: string; length: number; rank: number } | null = null;
  if (text !== "") {
    for (const merchant of live) {
      for (const alias of merchant.aliases) {
        if (alias.kind === "exact") continue;
        const matches =
          alias.kind === "contains"
            ? titleContains(alias.pattern, text)
            : (compileRegex?.(alias.pattern)(text) ?? false);
        if (!matches) continue;
        const rank = alias.rank ?? 0;
        const { length } = alias.pattern;
        if (best === null || length > best.length || (length === best.length && rank < best.rank)) {
          best = { merchantId: merchant.id, length, rank };
        }
      }
    }
  }
  if (best !== null) return { kind: "alias", merchantId: best.merchantId };
  if (key === "") return { kind: "none" };
  const resembling = resemblances(live, key);
  const [first, second] = resembling;
  if (first !== undefined && (second === undefined || second.length < first.length)) {
    return { kind: "suggested", merchantId: first.merchantId };
  }
  if (first !== undefined) {
    return {
      kind: "tied",
      merchantIds: resembling
        .filter((each) => each.length === first.length)
        .map((each) => each.merchantId),
    };
  }
  return learnable(key) ? { kind: "new", name: merchantNameOf(key) } : { kind: "none" };
}

/**
 * The merchants a normalized payee resembles, the longest name first.
 *
 * @param merchants - The live merchants.
 * @param key - The payee's normalized text.
 * @returns Each merchant resembled, with its normalized name's length.
 */
function resemblances(
  merchants: readonly MatchableMerchant[],
  key: string,
): { merchantId: string; length: number }[] {
  const firstWord = key.split(" ")[0] ?? "";
  const found: { merchantId: string; length: number }[] = [];
  for (const merchant of merchants) {
    const name = normalizePayee(merchant.name);
    const starts = learnable(name) && (key === name || key.startsWith(`${name} `));
    const sharesWord =
      letters(firstWord) >= FIRST_WORD_LETTERS &&
      merchant.aliases.some(
        (alias) => alias.kind === "exact" && alias.pattern.split(" ")[0] === firstWord,
      );
    if (starts || sharesWord) found.push({ merchantId: merchant.id, length: name.length });
  }
  return found.sort((a, b) => b.length - a.length);
}
