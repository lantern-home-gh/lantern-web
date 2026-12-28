// split-rules.ts: Lantern's own rules for names that are two things ("salt and pepper", "butter or margarine"): where
// such a name splits, and whether the split is sure enough to make without asking anyone.

// A split can't be undone (docs/decisions/1145-split-rules.md), so "sure" is narrow: every part must be a thing the
// starter map or the household's products already know, as a whole name once describing words in front are set
// aside. Anything else is only proposed, for the AI or an adult to settle, and a name holding a known single thing
// ("half and half") is never split at all.

import { STARTER_AISLES } from "../lists/aisles";
import { nameWords, normalizeName, singular } from "./normalize";

/** How a name's parts are joined: "and" names each of them, "or" a choice of one. */
export type SplitJoiner = "and" | "or";

/** A name read as several things. */
export interface NameSplit {
  /** The parts as written, in the name's order, with a word they share filled in ("chicken stock"). */
  readonly parts: readonly string[];
  readonly joiner: SplitJoiner;
  /** True when every part is a known thing, so the split can be made at once; otherwise it is only proposed. */
  readonly sure: boolean;
}

/** The most parts a name splits into; a longer run is more likely a dish than a shopping list. */
export const MAX_SPLIT_PARTS = 5;

/** The words that join parts, and how. */
const JOINERS: Readonly<Record<string, SplitJoiner>> = {
  and: "and",
  "&": "and",
  or: "or",
  "and/or": "or",
};

/**
 * Single things whose names hold "and", as words already made singular: a name holding one is never split. Each is a
 * thing bought as one (a carton, a box, a flavour of crisps), however its words read.
 */
const KEPT_WHOLE: readonly string[] = [
  "half and half",
  "mac and cheese",
  "macaroni and cheese",
  "sweet and sour",
  "sweet and spicy",
  "sweet and salty",
  "hot and sour",
  "salt and vinegar",
  "sour cream and onion",
  "cheese and onion",
  "fish and chip",
  "surf and turf",
  "cookie and cream",
  "bread and butter",
  "pork and bean",
  "frank and bean",
  "biscuit and gravy",
  "spaghetti and meatball",
  "peanut butter and jelly",
  "black and white",
  "rock and rye",
];

/**
 * Words in front of a thing that describe how it's sold or prepared without naming another thing, set aside only to
 * tell whether a part is known: "freshly ground black pepper" is black pepper, "kosher salt" is salt.
 */
const IN_FRONT: ReadonlySet<string> = new Set([
  "fresh",
  "freshly",
  "ground",
  "cracked",
  "kosher",
  "sea",
  "table",
  "flaky",
  "pink",
  "himalayan",
  "iodized",
  "smoked",
  "dried",
  "coarse",
  "coarsely",
  "fine",
  "finely",
  "chopped",
  "minced",
  "sliced",
  "diced",
  "grated",
  "shredded",
  "large",
  "medium",
  "small",
  "organic",
  "whole",
  "extra",
  "virgin",
  "good",
  "quality",
]);

/**
 * A name's words with "&" kept as "and", which `nameWords` would drop as punctuation, each made singular.
 *
 * @param tokens - The name's words as written.
 * @returns The words to compare.
 */
function comparable(tokens: readonly string[]): string[] {
  return tokens.flatMap((token) => (token === "&" ? ["and"] : nameWords(token).map(singular)));
}

/**
 * Whether a name holds one of the single things kept whole, as consecutive words.
 *
 * @param words - The name's comparable words.
 * @returns True for "half and half", "salt and vinegar chips", and the like.
 */
function holdsKeptWhole(words: readonly string[]): boolean {
  const text = ` ${words.join(" ")} `;
  return KEPT_WHOLE.some((phrase) => text.includes(` ${phrase} `));
}

/**
 * Whether a part is a known thing: the starter map's or the household's, whole, with describing words in front set
 * aside one at a time (keeping the last word).
 *
 * @param part - The part as written.
 * @param known - The household's own test, by comparison key.
 * @returns True when some form of it is known.
 */
function isKnown(part: string, known: (key: string) => boolean): boolean {
  const words = nameWords(part);
  for (let start = 0; start < words.length; start += 1) {
    const key = normalizeName(words.slice(start).join(" "));
    if (STARTER_AISLES.has(key) || known(key)) return true;
    if (!IN_FRONT.has(words[start] ?? "") || start === words.length - 1) return false;
  }
  return false;
}

/**
 * A name's words and commas, each comma a token of its own.
 *
 * @param name - The name.
 * @returns The tokens, as written.
 */
function tokensOf(name: string): string[] {
  return name
    .replace(/,/g, " , ")
    .split(/\s+/)
    .filter((token) => token !== "");
}

/**
 * How a token joins parts, if it is a joining word.
 *
 * @param token - A word as written.
 * @returns The joiner, or undefined for any other word (own keys only, so "constructor" is just a word).
 */
function joinerOf(token: string): SplitJoiner | undefined {
  const word = token.toLowerCase();
  return Object.hasOwn(JOINERS, word) ? JOINERS[word] : undefined;
}

/**
 * The parts of a name between its joining words and commas, as written, with how they're joined.
 *
 * @param name - The name, without its amount or note.
 * @returns The parts and joiner, or null for a name with no joining word, mixed ones, or an empty part.
 */
function readParts(name: string): { parts: string[][]; joiner: SplitJoiner } | null {
  const parts: string[][] = [[]];
  let joiner: SplitJoiner | null = null;
  for (const token of tokensOf(name)) {
    const joins = joinerOf(token);
    if (joins === undefined && token !== ",") {
      parts.at(-1)?.push(token);
      continue;
    }
    if (joins !== undefined && joiner !== null && joins !== joiner) return null;
    joiner = joins ?? joiner;
    // "salt, pepper, and oregano": a comma before the joining word ends no further part.
    if (parts.at(-1)?.length !== 0) parts.push([]);
  }
  if (joiner === null || parts.some((part) => part.length === 0) || parts.length < 2) return null;
  return { parts, joiner };
}

/**
 * Reads a name as several things, if it is: split at "and", "&", "or", or "and/or" (and the commas of a list before
 * them), a word the last part ends with filled into an earlier part that needs it ("chicken or vegetable stock" is
 * chicken stock or vegetable stock), and judged sure only when every part is known.
 *
 * @param name - The name as a line or item has it, without its amount or note, such as "salt and black pepper".
 * @param known - Whether the household has a product with a comparison key (`normalizeName`); none by default, so
 *   only the starter map counts.
 * @returns The split, or null for a name that isn't several things: no joining word, mixed "and" and "or", more than
 *   {@link MAX_SPLIT_PARTS} parts, or a known single thing such as "half and half".
 */
export function splitName(
  name: string,
  known: (key: string) => boolean = () => false,
): NameSplit | null {
  const read = readParts(name.trim());
  if (read === null || read.parts.length > MAX_SPLIT_PARTS) return null;
  if (holdsKeptWhole(comparable(name.trim().split(/\s+/)))) return null;
  const last = read.parts.at(-1) ?? [];
  const parts = read.parts.map((words, index) => {
    const part = words.join(" ");
    if (index === read.parts.length - 1 || last.length < 2) return part;
    // The longest ending of the last part that makes a known thing of this one, as "stock" does of "chicken".
    for (let from = 1; from < last.length; from += 1) {
      const filled = `${part} ${last.slice(from).join(" ")}`;
      if (isKnown(filled, known)) return filled;
    }
    // A lone word that is nothing on its own, as "red" in "red and green bell peppers", takes all but the last
    // part's first word; the split stays only proposed unless that is known.
    return words.length === 1 && !isKnown(part, known)
      ? `${part} ${last.slice(1).join(" ")}`
      : part;
  });
  return { parts, joiner: read.joiner, sure: parts.every((part) => isKnown(part, known)) };
}

/**
 * A parsed line's name and note as the one list they may be. The ingredient parser ends a name at its first comma, so
 * "salt, pepper, and paprika" reads as salt with the note "pepper, and paprika"; only a joining word in the note tells
 * such a list apart from "flour, sifted".
 *
 * @param name - The line's name, as parsed.
 * @param note - The line's note, as parsed.
 * @returns The name and note joined by a comma, for {@link splitName} to read, or null for a line without a name or a
 *   note, or whose note holds no joining word.
 */
export function commaList(name: string, note: string | null): string | null {
  if (note === null || name.trim() === "") return null;
  return tokensOf(note).some((token) => joinerOf(token) !== undefined) ? `${name}, ${note}` : null;
}

/**
 * Parts as one name, joined as the locale joins a list: "salt, pepper, and oregano", or "butter, margarine, or oil"
 * for a choice, where the joining word alone between each would read "salt and pepper and oregano".
 *
 * @param parts - The parts, in order.
 * @param joiner - How they're joined.
 * @param locale - The language to join them in, such as the household's.
 * @returns The name.
 */
export function joinParts(parts: readonly string[], joiner: SplitJoiner, locale: string): string {
  const type = joiner === "or" ? "disjunction" : "conjunction";
  return new Intl.ListFormat(locale, { type }).format(parts);
}
