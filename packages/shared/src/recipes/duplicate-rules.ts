// duplicate-rules.ts: Lantern's own rules for duplicate products: when two names are surely one thing to buy, and when
// they are only close enough for an adult to look at, without asking anyone.

// A sure pair is merged at once and a merge can't be undone (docs/decisions/1111-duplicate-rules.md), so "same" is
// narrow: the names may differ only by a plural on any word, spaces or hyphens, or a spelling or name on the list
// below. Word order isn't enough ("chocolate milk" and "milk chocolate"), and neither is a letter or two ("chives" and
// "chiles"); those are flagged at most, since flags only ask.

import { nameWords, singular } from "./normalize";

/**
 * Regional spellings and names for one thing, each mapped to one of them, as words already made singular. Left out,
 * since they name different things in different places: coriander (the seed, or the leaves called cilantro),
 * cornflour (cornstarch, or ground corn), prawn and shrimp, tomato purée (paste, or a thin sauce), chile and chili
 * (a pepper, or a spice blend), mince, jelly, biscuit, and chips.
 */
const VARIANTS: readonly (readonly [string, string])[] = [
  ["bicarbonate of soda", "baking soda"],
  ["bicarbonate soda", "baking soda"],
  ["bicarb soda", "baking soda"],
  ["bicarb", "baking soda"],
  ["confectioner sugar", "powdered sugar"],
  ["icing sugar", "powdered sugar"],
  ["caster sugar", "superfine sugar"],
  ["castor sugar", "superfine sugar"],
  ["garbanzo bean", "chickpea"],
  ["garbanzo", "chickpea"],
  ["spring onion", "green onion"],
  ["scallion", "green onion"],
  ["double cream", "heavy cream"],
  ["plain flour", "all purpose flour"],
  ["cling film", "plastic wrap"],
  ["clingfilm", "plastic wrap"],
  ["cling wrap", "plastic wrap"],
  ["aubergine", "eggplant"],
  ["courgette", "zucchini"],
  ["capsicum", "bell pepper"],
  ["beetroot", "beet"],
  ["swede", "rutabaga"],
  ["mangetout", "snow pea"],
  ["rocket", "arugula"],
  ["wholemeal", "whole wheat"],
  ["filo", "phyllo"],
  ["chilli", "chili"],
  ["yoghurt", "yogurt"],
  ["yogourt", "yogurt"],
  ["doughnut", "donut"],
  ["catsup", "ketchup"],
  ["flavour", "flavor"],
  ["colour", "color"],
  ["aluminium", "aluminum"],
  ["nappy", "diaper"],
];

/**
 * Words that describe a thing without naming a different one, so a name with only these added ("fresh basil",
 * "parmesan cheese") may be the same thing: an adult decides. "Cheese" is here as a word names often add or drop.
 * Left out, since they make it another thing to buy: sweet, dried, ground, frozen, smoked, and the like.
 */
const DESCRIBING: ReadonlySet<string> = new Set([
  "fresh",
  "organic",
  "large",
  "medium",
  "small",
  "whole",
  "raw",
  "ripe",
  "extra",
  "jumbo",
  "baby",
  "plain",
  "natural",
  "pure",
  "free",
  "range",
  "virgin",
  "unsalted",
  "salted",
  "cheese",
]);

/**
 * A name's words for the rules: each made singular, then the spellings and names above replaced, longest first.
 *
 * @param name - A product's name.
 * @returns Its words, such as ["chili", "flake"] for "Chilli flakes".
 */
export function duplicateWords(name: string): string[] {
  let text = ` ${nameWords(name).map(singular).join(" ")} `;
  for (const [from, to] of VARIANTS) {
    // NOTE: a loop rather than replaceAll, which misses a phrase right after one it replaced: they share a space.
    while (text.includes(` ${from} `)) text = text.replace(` ${from} `, ` ${to} `);
  }
  return text.split(" ").filter((word) => word !== "");
}

/**
 * The key two surely identical names share: their rule words with the spaces dropped, so "all-purpose flour", "All
 * purpose flours", and "plain flour" are one.
 *
 * @param name - A product's name.
 * @returns The key; empty for a name with no letters or digits.
 */
export function duplicateKey(name: string): string {
  return duplicateWords(name).join("");
}

/**
 * The edit distance between two texts: the fewest single-character insertions, deletions, and substitutions.
 *
 * @param a - One text.
 * @param b - The other.
 * @returns The distance.
 */
export function editDistance(a: string, b: string): number {
  let previous = Array.from({ length: b.length + 1 }, (_value, index) => index);
  for (let i = 1; i <= a.length; i += 1) {
    const row = [i];
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      row.push(
        Math.min((previous[j] ?? 0) + 1, (row[j - 1] ?? 0) + 1, (previous[j - 1] ?? 0) + cost),
      );
    }
    previous = row;
  }
  return previous[b.length] ?? 0;
}

/**
 * The typo distance two names may be apart and still be flagged: one letter from five letters, two from nine. Short
 * words are too often a letter apart while different ("rice" and "dice").
 *
 * @param a - One text.
 * @param b - The other.
 * @returns Whether they are within it.
 */
export function withinTypoDistance(a: string, b: string): boolean {
  const shorter = Math.min(a.length, b.length);
  const allowed = shorter >= 9 ? 2 : shorter >= 5 ? 1 : 0;
  // NOTE: lengths further apart than that can't be within it, and skipping the distance there keeps a household's
  // every pair of products cheap to compare.
  if (allowed === 0 || Math.abs(a.length - b.length) > allowed) return false;
  return editDistance(a, b) <= allowed;
}

/** A name read once for the rules, so comparing it with many others reads it only once. */
export interface RuleName {
  /** Its rule words ({@link duplicateWords}). */
  readonly words: readonly string[];
  /** The words with the spaces dropped ({@link duplicateKey}). */
  readonly key: string;
  /** The words joined by spaces, for the typo distance. */
  readonly spaced: string;
  /** Its digits, which two names flagged as close must share. */
  readonly digits: string;
}

/**
 * Reads a name for the rules.
 *
 * @param name - A product's name.
 * @returns What {@link ruleVerdictOf} compares.
 */
export function ruleName(name: string): RuleName {
  const words = duplicateWords(name);
  const spaced = words.join(" ");
  return { words, key: words.join(""), spaced, digits: spaced.replace(/\D/g, "") };
}

/**
 * What the rules make of two product names: `same` when they surely name one thing, `close` when an adult should
 * look (one name with only describing words added, or a likely misspelling, whose numbers agree, so "1% milk" and
 * "2% milk" aren't flagged), and null otherwise.
 *
 * @param a - One product's name.
 * @param b - The other's.
 * @returns The verdict, or null.
 */
export function ruleVerdict(a: string, b: string): "same" | "close" | null {
  return ruleVerdictOf(ruleName(a), ruleName(b));
}

/**
 * {@link ruleVerdict} for names already read with {@link ruleName}, as the duplicates finder compares every pair.
 *
 * @param x - One product's name, read.
 * @param y - The other's.
 * @returns The verdict, or null.
 */
export function ruleVerdictOf(x: RuleName, y: RuleName): "same" | "close" | null {
  if (x.words.length === 0 || y.words.length === 0) return null;
  if (x.key === y.key) return "same";
  const [small, large] = x.words.length <= y.words.length ? [x.words, y.words] : [y.words, x.words];
  const extra = [...large];
  const contained = small.every((word) => {
    const at = extra.indexOf(word);
    if (at === -1) return false;
    extra.splice(at, 1);
    return true;
  });
  if (
    contained &&
    extra.length > 0 &&
    extra.every((word) => DESCRIBING.has(word)) &&
    small.some((word) => !DESCRIBING.has(word))
  ) {
    return "close";
  }
  if (x.digits !== y.digits) return null;
  return withinTypoDistance(x.spaced, y.spaced) ? "close" : null;
}
