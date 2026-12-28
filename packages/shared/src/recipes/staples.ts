// staples.ts: the ingredients most kitchens already have, so adding meals to the grocery list leaves them unticked until
// someone chooses them: nobody wants "salt" on every week's list.

import { normalizeName } from "./normalize";

/** The staples, as recipes name them; compared after {@link normalizeName}, so "sea salt" and "Sea Salt" match. */
export const PANTRY_STAPLES: readonly string[] = [
  "salt",
  "sea salt",
  "kosher salt",
  "table salt",
  "pepper",
  "black pepper",
  "ground black pepper",
  "salt and pepper",
  "water",
  "ice",
  "oil",
  "olive oil",
  "vegetable oil",
  "sunflower oil",
  "cooking spray",
];

const KEYS = new Set(PANTRY_STAPLES.map((name) => normalizeName(name)));

/**
 * The words recipes put around salt and pepper, which don't make them something else to buy: "fine pink Himalayan
 * salt" and "freshly ground black pepper" are still salt and pepper. Compared after {@link normalizeName}.
 */
const STAPLE_WORDS = new Set([
  "fine",
  "coarse",
  "coarsely",
  "flaky",
  "flake",
  "pink",
  "himalayan",
  "kosher",
  "sea",
  "table",
  "iodized",
  "black",
  "white",
  "freshly",
  "fresh",
  "ground",
  "cracked",
]);

/**
 * The staples a name joins with "and", "&", or "+".
 *
 * @param name - An ingredient's name, as parsed from its line.
 * @returns How many staples it names, or 0 when any part isn't one, even without the words around salt and pepper.
 */
function staplesNamed(name: string): number {
  const parts = name.split(/\s+(?:and|&|\+)\s+/i).map((part) => normalizeName(part));
  const staple = (part: string): boolean => {
    if (KEYS.has(part)) return true;
    const bare = part
      .split(" ")
      .filter((word) => !STAPLE_WORDS.has(word))
      .join(" ");
    return KEYS.has(bare);
  };
  return parts.every(staple) ? parts.length : 0;
}

/**
 * Whether an ingredient is a pantry staple, or several joined, as in "kosher salt and freshly ground black pepper".
 *
 * @param name - The ingredient's name, as parsed from its line.
 * @returns True for one in {@link PANTRY_STAPLES}, also with the words recipes put around salt and pepper, or several
 *   of them joined.
 */
export function isPantryStaple(name: string): boolean {
  return staplesNamed(name) > 0;
}
