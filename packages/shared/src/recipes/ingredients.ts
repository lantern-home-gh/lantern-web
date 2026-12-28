// ingredients.ts: ingredient lines as recipes are written, read into a quantity, a unit, a name, and a note. The
// original text is always kept.

// Lines such as "1 (14 oz) can diced tomatoes", "2½ cups flour", and "3-4 cloves garlic, minced", for import, the
// editor, quick add, and the grocery list (docs/decisions/221-ingredient-lines.md).

import * as z from "zod";
import { unitCodeSchema, type UnitCode } from "./units";

/**
 * One ingredient line as a recipe stores it. `text` is the line as written; the rest is what was read from it, and the
 * product it names (LST-10), which only the server sets: null for a line that names nothing readable, and for lines
 * saved before products, so those still read. A line naming several things (LST-12, "salt and pepper") lists every
 * product in `productIds`, `productId` being the first, and `either` says it names a choice of them ("butter or
 * margarine"); both are absent on a line naming one product and on lines saved, or cached, before them, so readers go
 * through {@link lineProducts}.
 */
export const ingredientSchema = z.object({
  text: z.string().max(500),
  qty: z.number().positive().nullable(),
  qtyMax: z.number().positive().nullable(),
  unit: unitCodeSchema.nullable(),
  name: z.string().max(200),
  note: z.string().max(300).nullable(),
  section: z.string().max(100).nullable(),
  productId: z.uuid().nullable().default(null),
  productIds: z.array(z.uuid()).min(2).max(5).optional(),
  either: z.boolean().optional(),
});

export type Ingredient = z.infer<typeof ingredientSchema>;

/**
 * Every product a line names, in its order: its `productIds` when it names several (LST-12), else its one product.
 *
 * @param line - The line.
 * @returns The products' ids; none for a line without a product.
 */
export function lineProducts(line: Pick<Ingredient, "productId" | "productIds">): string[] {
  if (line.productIds !== undefined) return [...line.productIds];
  return line.productId === null ? [] : [line.productId];
}

/** The vulgar fractions recipes use, as ASCII; NFKC would turn ½ into "1⁄2" with a fraction slash. */
const VULGAR: Readonly<Record<string, string>> = {
  "½": "1/2",
  "⅓": "1/3",
  "⅔": "2/3",
  "¼": "1/4",
  "¾": "3/4",
  "⅕": "1/5",
  "⅖": "2/5",
  "⅗": "3/5",
  "⅘": "4/5",
  "⅙": "1/6",
  "⅚": "5/6",
  "⅛": "1/8",
  "⅜": "3/8",
  "⅝": "5/8",
  "⅞": "7/8",
};

/**
 * A line tidied for reading: vulgar fractions as ASCII ("1½" becomes "1 1/2"), compatibility characters folded,
 * the fraction slash read as "/", every dash as "-", bullets stripped, and whitespace collapsed.
 *
 * @param line - The line as written.
 * @returns The tidied line.
 */
function tidy(line: string): string {
  return line
    .replace(/(\d)?([½⅓⅔¼¾⅕⅖⅗⅘⅙⅚⅛⅜⅝⅞])/gu, (_match, digit: string | undefined, glyph: string) => {
      const fraction = VULGAR[glyph] ?? glyph;
      return digit === undefined ? ` ${fraction}` : `${digit} ${fraction}`;
    })
    .normalize("NFKC")
    .replace(/⁄/gu, "/")
    .replace(/[‐-―−]/gu, "-")
    .replace(/\s+/gu, " ")
    .trim()
    .replace(/^(?:[-*•·‣◦▪▫]\s*)+/u, "")
    .trim();
}

/** The quantity words a line may start with. */
const NUMBER_WORDS: Readonly<Record<string, number>> = {
  a: 1,
  an: 1,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  half: 0.5,
  dozen: 12,
};

/** Words after "a" that make it no quantity at all: "a few sprigs" is not one few. */
const VAGUE = new Set(["few", "little", "bit", "couple", "splash"]);

/**
 * What joins a mixed number's whole part to its fraction: a space, a dash ("1-1/2", read before a range could take it
 * as one to a half), or "and" ("1 and 1/2").
 */
const MIXED_JOIN = String.raw`(?: | ?- ?| (?:and|&) )`;

/** A number: a mixed number, a fraction, or a decimal with a point or a comma. Patterns with it ignore case ("And"). */
const NUMBER = String.raw`(?:\d+${MIXED_JOIN}\d+/\d+|\d+/\d+|\d+(?:[.,]\d+)?)`;

/** A mixed number alone, as {@link numberValue} reads it. */
const MIXED = new RegExp(String.raw`^(\d+)${MIXED_JOIN}(\d+)/(\d+)$`, "i");

/**
 * Reads a numeric quantity as written.
 *
 * @param text - "1 1/2", "1-1/2", "1 and 1/2", "3/4", "1.5", "1,5", or "1,000".
 * @returns The value.
 */
function numberValue(text: string): number {
  const mixed = MIXED.exec(text);
  if (mixed !== null) return Number(mixed[1]) + Number(mixed[2]) / Number(mixed[3]);
  const fraction = /^(\d+)\/(\d+)$/.exec(text);
  if (fraction !== null) return Number(fraction[1]) / Number(fraction[2]);
  // A comma before exactly three digits groups thousands; before one or two, it is a decimal comma.
  if (/^\d+,\d{3}$/.test(text)) return Number(text.replace(",", ""));
  return Number(text.replace(",", "."));
}

/** What {@link readQuantity} finds at the start of a line. */
interface Quantity {
  readonly qty: number;
  readonly qtyMax: number | null;
  /** The rest of the line. */
  readonly rest: string;
}

/**
 * Reads the quantity a line starts with: a number or a range of numbers ("3-4", "2 to 3"), or a word ("a", "two",
 * "half a", "a dozen"), counting dozens after either ("2 dozen", "half a dozen").
 *
 * @param line - A tidied line.
 * @returns The quantity and the rest, or null when the line doesn't start with one.
 */
function readQuantity(line: string): Quantity | null {
  // "Half and half" is cream and milk, not half of something called "and half".
  if (/^half\s*(?:and|&|-and-)\s*half\b/i.test(line)) return null;
  // A letter may follow the number ("500g"), and so may a multiplication sign ("3×milk", "2×400g tins").
  const numeric = new RegExp(
    String.raw`^(${NUMBER})(?:\s*(?:-|to|or)\s*(${NUMBER}))?(?=\s|$|[a-zA-Z×])`,
    "i",
  ).exec(line);
  if (numeric !== null) {
    const qty = numberValue(numeric[1] ?? "");
    const top = numeric[2] === undefined ? null : numberValue(numeric[2]);
    if (!(qty > 0)) return null;
    return dozens({
      qty,
      qtyMax: top !== null && top > qty ? top : null,
      rest: line.slice(numeric[0].length).trim(),
    });
  }
  // "A dozen", and half of one however it's said: "half a dozen", "half dozen", "a half-dozen".
  const dozen = /^(?:a\s+)?(half(?:\s+a)?(?:\s+|-))?dozen\b/i.exec(line);
  if (dozen !== null) {
    const qty = dozen[1] === undefined ? 12 : 6;
    return { qty, qtyMax: null, rest: line.slice(dozen[0].length).trim() };
  }
  const half = /^half(?:\s+(?:a|an))?\b/i.exec(line);
  if (half !== null) return { qty: 0.5, qtyMax: null, rest: line.slice(half[0].length).trim() };
  const word = /^([a-z]+)\s+(\S+)/i.exec(line);
  const value = word === null ? undefined : NUMBER_WORDS[(word[1] ?? "").toLowerCase()];
  if (word === null || value === undefined || VAGUE.has((word[2] ?? "").toLowerCase())) return null;
  return dozens({ qty: value, qtyMax: null, rest: line.slice((word[1] ?? "").length).trim() });
}

/**
 * Reads a count a line ends with, written as a multiplier after a name: "milk x3", "eggs x 6", "lemons ×2". A digit
 * before it makes it no count, so "baking dish 9 x 13" stays a name.
 *
 * @param line - A tidied line without a quantity at its start.
 * @returns The count and the name before it, or null when the line doesn't end with one.
 */
function readTrailingTimes(line: string): Quantity | null {
  const multiplier = /^(.*\p{L})\s+[x×]\s?([1-9]\d*)$/iu.exec(line);
  if (multiplier === null) return null;
  return { qty: Number(multiplier[2]), qtyMax: null, rest: (multiplier[1] ?? "").trim() };
}

/**
 * A quantity followed by "dozen", counted in ones: "2 dozen eggs" is 24 eggs, not two of something called "dozen
 * eggs". Any other quantity is returned as it is.
 *
 * @param quantity - A quantity as read, with the rest of its line.
 * @returns The quantity in ones, with "dozen" taken off the rest.
 */
function dozens(quantity: Quantity): Quantity {
  const dozen = /^dozen\b\s*/i.exec(quantity.rest);
  if (dozen === null) return quantity;
  return {
    qty: times(quantity.qty, 12),
    qtyMax: quantity.qtyMax === null ? null : times(quantity.qtyMax, 12),
    rest: quantity.rest.slice(dozen[0].length),
  };
}

/** How each unit is written, by code: its spellings, matched without case except where noted. */
const SPELLINGS: Readonly<Record<UnitCode, readonly string[]>> = {
  g: ["g", "gr", "gram", "gramme"],
  kg: ["kg", "kilo", "kilogram", "kilogramme"],
  mg: ["mg", "milligram"],
  oz: ["oz", "ounce"],
  lb: ["lb", "pound"],
  ml: ["ml", "millilitre", "milliliter"],
  cl: ["cl", "centilitre", "centiliter"],
  dl: ["dl", "decilitre", "deciliter"],
  l: ["l", "litre", "liter", "ltr"],
  tsp: ["tsp", "teaspoon", "ts"],
  tbsp: ["tbsp", "tablespoon", "tbs", "tbl", "tblsp"],
  floz: ["fl oz", "fl. oz", "floz", "fluid ounce", "fluid oz"],
  cup: ["cup"],
  pint: ["pint", "pt"],
  quart: ["quart", "qt"],
  gallon: ["gallon", "gal"],
  clove: ["clove"],
  can: ["can", "tin"],
  jar: ["jar"],
  package: ["package", "pkg", "pack"],
  packet: ["packet", "sachet"],
  bunch: ["bunch"],
  sprig: ["sprig"],
  head: ["head"],
  stalk: ["stalk"],
  slice: ["slice"],
  piece: ["piece", "pc"],
  pinch: ["pinch"],
  dash: ["dash"],
  handful: ["handful"],
  knob: ["knob"],
  stick: ["stick"],
  sheet: ["sheet"],
  bag: ["bag"],
  bottle: ["bottle"],
  box: ["box"],
  cube: ["cube"],
  drop: ["drop"],
};

/** Every spelling with its unit, longest first, so "fl oz" wins over "fl" and "tbsp" over "tbs". */
const UNIT_PHRASES: readonly (readonly [string, UnitCode])[] = Object.entries(SPELLINGS)
  .flatMap(([code, spellings]) =>
    spellings.map((spelling) => [spelling, code as UnitCode] as const),
  )
  .sort((a, b) => b[0].length - a[0].length);

/**
 * Reads the unit a text starts with: the longest spelling, in the singular or a plural, with an optional dot, then a
 * word boundary. Case is ignored, except that a capital T alone is a tablespoon and a small t a teaspoon; a lone c, of
 * either case, is a cup, as American recipes write it ("4 c. chicken broth", #1330).
 *
 * @param text - What follows the quantity.
 * @returns The unit and the rest, or null.
 */
function readUnit(text: string): { readonly unit: UnitCode; readonly rest: string } | null {
  const letter = /^([TtCc])\.?(?=\s|$)/.exec(text);
  if (letter !== null) {
    const unit = letter[1] === "T" ? "tbsp" : letter[1] === "t" ? "tsp" : "cup";
    return { unit, rest: text.slice(letter[0].length).trim() };
  }
  const lower = text.toLowerCase();
  for (const [spelling, unit] of UNIT_PHRASES) {
    if (!lower.startsWith(spelling)) continue;
    const plural = /^(?:es|s)?\.?(?=\s|$|[,;)])/.exec(lower.slice(spelling.length));
    if (plural === null) continue;
    return { unit, rest: text.slice(spelling.length + plural[0].length).trim() };
  }
  return null;
}

/** One size word or cut of meat, "medium-sized" among them, as a pattern's alternatives. */
const SIZE_WORD = [
  "extra[- ]large",
  "(?:small|medium|large|big)(?:-sized?)?",
  "heaping|heaped|level|generous|scant",
  "boneless|skinless|bone[- ]in|skin[- ]on",
].join("|");

/**
 * Size words and the cut of meat, which go to the note: "2 large eggs" is two eggs, large, and "boneless, skinless
 * chicken breasts" are chicken breasts, whose comma would otherwise leave "boneless" as the name (#1014). Each must
 * be a whole word, so "medium-grain rice" and "small-curd cottage cheese" stay whole names, while size words joined
 * by a hyphen ("boneless-skinless") are read as one.
 */
const SIZE = new RegExp(
  String.raw`^((?:${SIZE_WORD})(?:-(?:${SIZE_WORD}))*)(?=[\s,]|$)(?:\s*,\s*|\s+and\s+|\s*)`,
  "i",
);

/** Phrases at the end of a line that are a note, not part of the name. */
const TRAILING_NOTE = /\s*,?\s*\b(to taste|optional|divided|for serving)\s*$/i;

/** Units that are containers: counted with their size ("1 can, 28 ounce"), the line's amount is the size (#1098). */
const CONTAINERS: ReadonlySet<UnitCode> = new Set<UnitCode>([
  "can",
  "jar",
  "package",
  "packet",
  "bag",
  "bottle",
  "box",
]);

/** The units a container's size is given in: weights and volumes. */
const MEASURES: ReadonlySet<UnitCode> = new Set<UnitCode>([
  "g",
  "kg",
  "mg",
  "oz",
  "lb",
  "ml",
  "cl",
  "dl",
  "l",
  "floz",
  "cup",
  "pint",
  "quart",
  "gallon",
]);

/** "28-ounce" as "28 ounce", so the number reads apart from its unit. */
const NUMBER_DASH_UNIT = new RegExp(String.raw`^(${NUMBER})\s*-\s*(?=[a-z])`, "i");

/**
 * Reads a size a text starts with: a single quantity and a weight or volume, as in "28 ounce", "14.5 oz", "400 g", or
 * "28-ounce".
 *
 * @param text - A tidied text.
 * @returns The size and the rest, or null.
 */
function readSize(
  text: string,
): { readonly qty: number; readonly unit: UnitCode; readonly rest: string } | null {
  const quantity = readQuantity(text.replace(NUMBER_DASH_UNIT, "$1 "));
  // A single quantity: a range is no size.
  if (quantity?.qtyMax !== null) return null;
  const read = readUnit(quantity.rest);
  if (read === null || !MEASURES.has(read.unit)) return null;
  return { qty: quantity.qty, unit: read.unit, rest: read.rest };
}

/**
 * Reads a note's piece that is only a container's size: "28 ounce", "9 oz each", or with the same size in other
 * units after it, "14 oz/400 g" or "14 oz or 400 g".
 *
 * @param piece - One comma-separated piece of a note.
 * @returns The size, or null when the piece says anything else.
 */
function sizeNote(piece: string): { readonly qty: number; readonly unit: UnitCode } | null {
  const size = readSize(piece.replace(/\s*\/\s*/gu, " / ").trim());
  if (size === null || !/^(?:each|(?:\/|or\s).*)?$/i.test(size.rest)) return null;
  return { qty: size.qty, unit: size.unit };
}

/**
 * A product of a quantity and a size, without floating-point dust: 3 × 14.5 is 43.5, not 43.50000000000001.
 *
 * @param a - The count.
 * @param b - The size of each.
 * @returns The product, to three decimals.
 */
function times(a: number, b: number): number {
  return Math.round(a * b * 1000) / 1000;
}

/**
 * An ingredient counted in containers of a given size, read as its amount, which is what a cook measures and a shopper
 * buys: "1 can crushed tomatoes, 28 ounce" is 28 oz, and "2 packages tortellini, 9 ounce" 18 oz (#1098). The size
 * leaves the note. A container without a size ("1 can black beans") and every other line are returned as they are.
 * The parser applies it to every line, and the server to the lines it reads back, so recipes saved before read the
 * same way.
 *
 * @param ingredient - A line as read.
 * @returns The line with its amount.
 */
export function amountOfContainers(ingredient: Ingredient): Ingredient {
  const { qty, qtyMax, unit, note } = ingredient;
  if (qty === null || unit === null || note === null || !CONTAINERS.has(unit)) return ingredient;
  const pieces = note.split(/\s*,\s*/u);
  for (const [index, piece] of pieces.entries()) {
    const size = sizeNote(piece);
    if (size === null) continue;
    const others = pieces.filter((_piece, at) => at !== index).join(", ");
    return {
      ...ingredient,
      qty: times(qty, size.qty),
      qtyMax: qtyMax === null ? null : times(qtyMax, size.qty),
      unit: size.unit,
      note: others === "" ? null : others,
    };
  }
  return ingredient;
}

/**
 * Reads one ingredient line, a container of a given size read as its amount ({@link amountOfContainers}).
 *
 * @param line - The line as written.
 * @param section - The heading it falls under, such as "For the sauce", or null.
 * @returns What it says: a line that can't be read keeps its text as the name, with no quantity or unit.
 */
export function parseIngredientLine(line: string, section: string | null = null): Ingredient {
  return amountOfContainers(parseCountedIngredientLine(line, section));
}

/**
 * Reads one ingredient line with its containers still counted: "1 (28 ounce) can crushed tomatoes" is one can, its
 * size in the note, where {@link parseIngredientLine} reads 28 oz. The name is the same either way; categorizing
 * reads the container from this, to file a can or jar as canned whatever its size.
 *
 * @param line - The line as written.
 * @param section - The heading it falls under, such as "For the sauce", or null.
 * @returns What it says: a line that can't be read keeps its text as the name, with no quantity or unit.
 */
export function parseCountedIngredientLine(
  line: string,
  section: string | null = null,
): Ingredient {
  const text = line.trim().slice(0, 500);
  const notes: string[] = [];
  // Parentheses hold notes wherever they are: "1 (14 oz) can", "2 cups (250 g) flour", "butter (softened)".
  let rest = tidy(text).replace(/\s*\(([^()]*)\)\s*/gu, (_match, inside: string) => {
    if (inside.trim() !== "") notes.push(inside.trim());
    return " ";
  });
  rest = rest.replace(/\s+/gu, " ").trim();

  let qty: number | null = null;
  let qtyMax: number | null = null;
  let unit: UnitCode | null = null;
  const quantity = readQuantity(rest) ?? readTrailingTimes(rest);
  if (quantity !== null) {
    ({ qty, qtyMax, rest } = quantity);
    // "2 x 400g tins", or with the multiplication sign, "2 × 400 g cans": the size of each goes to the note.
    const each = new RegExp(String.raw`^[x×]\s*(${NUMBER})\s*([a-z]+\.?)\s+`, "i").exec(rest);
    const eachUnit = each === null ? null : readUnit(each[2] ?? "");
    if (each !== null && eachUnit !== null) {
      notes.push(`${each[1] ?? ""} ${eachUnit.unit}`);
      rest = rest.slice(each[0].length);
    } else {
      // A plain multiplier, "3 x milk", "3x milk", or "3× milk", once read as a product called "x milk". An x needs a
      // space after it, so "3 xl eggs" and "1 x-large egg" keep theirs.
      rest = rest.replace(/^(?:x\s+|×\s*)/i, "");
    }
    // "1 28-ounce can" or "2 14.5 oz cans": a size before its container is the size of each, as above.
    const before = readSize(rest);
    const container = before === null ? null : readUnit(before.rest);
    if (before !== null && container !== null && CONTAINERS.has(container.unit)) {
      notes.push(`${String(before.qty)} ${before.unit}`);
      rest = before.rest;
    }
  }
  const sizes = (): void => {
    for (let size = SIZE.exec(rest); size !== null; size = SIZE.exec(rest)) {
      notes.push((size[1] ?? "").toLowerCase());
      rest = rest.slice(size[0].length);
    }
  };
  sizes();
  const read = readUnit(rest);
  // A unit without a quantity is read only where it can't be the name: "pinch of salt" is one pinch, "Can" is a name.
  if (read !== null && (quantity !== null || /^of\s/i.test(read.rest))) {
    unit = read.unit;
    rest = read.rest;
    qty ??= 1;
  }
  sizes();
  // "1/2 tsp each salt and pepper": the amount is for each thing named, which the note keeps, and the name follows.
  const each = quantity === null ? null : /^each\b(?:\s+of\b)?\s*/i.exec(rest);
  if (each !== null) {
    notes.push("each");
    rest = rest.slice(each[0].length);
  }
  rest = rest.replace(/^of\s+/i, "");

  const comma = rest.indexOf(",");
  if (comma >= 0) {
    const after = rest.slice(comma + 1).trim();
    if (after !== "") notes.push(after);
    rest = rest.slice(0, comma);
  }
  const trailing = TRAILING_NOTE.exec(rest);
  if (trailing !== null) {
    notes.unshift((trailing[1] ?? "").toLowerCase());
    rest = rest.slice(0, trailing.index);
  }
  const name = rest.replace(/[\s.;:]+$/u, "").trim();
  return {
    text,
    qty,
    qtyMax,
    unit,
    name: (name === "" ? text : name).slice(0, 200),
    note: notes.length === 0 ? null : notes.join(", ").slice(0, 300),
    section,
    // Found or made by the server when it saves the line.
    productId: null,
  };
}

/**
 * Whether a line is a heading over the lines after it: it ends with a colon and has no quantity, as in "For the
 * sauce:".
 *
 * @param line - The line as written.
 * @returns The heading without its colon, or null.
 */
export function readHeading(line: string): string | null {
  const tidied = tidy(line);
  if (!tidied.endsWith(":") || readQuantity(tidied) !== null) return null;
  const heading = tidied.slice(0, -1).trim();
  return heading === "" ? null : heading.slice(0, 100);
}

/**
 * Reads a recipe's ingredient lines: blank lines are skipped, and a heading sets the section of the lines after it.
 *
 * @param lines - The lines as written.
 * @returns One ingredient per line that isn't blank or a heading.
 */
export function parseIngredientLines(lines: readonly string[]): Ingredient[] {
  let section: string | null = null;
  const ingredients: Ingredient[] = [];
  for (const line of lines) {
    if (line.trim() === "") continue;
    const heading = readHeading(line);
    if (heading !== null) {
      section = heading;
      continue;
    }
    ingredients.push(parseIngredientLine(line, section));
  }
  return ingredients;
}
