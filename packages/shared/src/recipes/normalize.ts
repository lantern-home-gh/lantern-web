// normalize.ts: the key two ingredient or list-item names are compared by, so "Eggs", "egg" and "jalapeño" match
// "eggs", "Egg" and "jalapeno" when lines merge and aisles are looked up.

/** Plurals the suffix rules below would get wrong, mapped to the singular they should give. */
const SINGULAR: Readonly<Record<string, string>> = {
  asparagus: "asparagus",
  hummus: "hummus",
  couscous: "couscous",
  molasses: "molasses",
  swiss: "swiss",
  leaves: "leaf",
  halves: "half",
  loaves: "loaf",
  cookies: "cookie",
  pies: "pie",
  brownies: "brownie",
  // -ie and -che nouns the -ies and -ches rules cut to "veggy" and "quich", which match no singular (#1378).
  veggies: "veggie",
  smoothies: "smoothie",
  hoagies: "hoagie",
  pierogies: "pierogi",
  quiches: "quiche",
  brioches: "brioche",
  ganaches: "ganache",
};

/**
 * A word made singular by its ending: berries → berry, tomatoes → tomato, peaches → peach, eggs → egg. Words ending
 * in "ss", "us" or "is" are left alone. It only has to be consistent, since the result is a key, not shown text.
 *
 * @param word - A lowercase word.
 * @returns Its singular.
 */
export function singular(word: string): string {
  const known = SINGULAR[word];
  if (known !== undefined) return known;
  if (word.length <= 3 || /(?:ss|us|is)$/.test(word)) return word;
  if (word.endsWith("ies")) return `${word.slice(0, -3)}y`;
  if (word.endsWith("oes")) return word.slice(0, -2);
  if (/(?:ches|shes|xes|sses|zes)$/.test(word)) return word.slice(0, -2);
  if (word.endsWith("s")) return word.slice(0, -1);
  return word;
}

/**
 * A name's words: lowercase, accents removed, and punctuation taken as spaces, so "Jalapeños, all-purpose" is
 * "jalapenos", "all", "purpose".
 *
 * @param name - A name as written.
 * @returns Its words, none for a name with no letters or digits.
 */
export function nameWords(name: string): string[] {
  return name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .split(/\s+/)
    .filter((word) => word !== "");
}

/**
 * The comparison key of a name: lowercase, accents and punctuation removed, spaces collapsed, and the last word made
 * singular.
 *
 * @param name - Such as "Jalapeños" or "large eggs".
 * @returns Such as "jalapeno" or "large egg"; an empty string for a name with no letters or digits.
 */
export function normalizeName(name: string): string {
  const words = nameWords(name);
  const last = words.pop();
  return last === undefined ? "" : [...words, singular(last)].join(" ");
}
