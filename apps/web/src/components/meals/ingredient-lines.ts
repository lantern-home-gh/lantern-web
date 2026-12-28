// ingredient-lines.ts: what a recipe's lists need before they draw: an ingredient scaled to the servings chosen, its
// name (its product's), and lines grouped into their sections ("For the sauce") in the order they were written.

import {
  joinParts,
  lineProducts,
  scaleQuantity,
  singular,
  unitCount,
  type Ingredient,
} from "@app/shared";

/** A run of consecutive lines in one section; null for lines before any section. */
export interface Section<Line> {
  readonly section: string | null;
  readonly lines: readonly Line[];
}

/**
 * Groups lines into their sections, keeping the recipe's order: a section that comes back later starts a new group,
 * as the recipe was written.
 *
 * @param lines - Ingredients or steps.
 * @returns The groups, in order.
 */
export function sectionsOf<Line extends { readonly section?: string | null }>(
  lines: readonly Line[],
): Section<Line>[] {
  const groups: { section: string | null; lines: Line[] }[] = [];
  for (const line of lines) {
    const section = line.section ?? null;
    const last = groups.at(-1);
    if (last?.section === section) last.lines.push(line);
    else groups.push({ section, lines: [line] });
  }
  return groups;
}

/**
 * The name a line with an amount shows: its product's (LST-10), so renaming or merging a product renames it in every
 * recipe; for a line naming several (LST-12), theirs joined as the locale joins a list, with "or" for a choice; its
 * own until the products load, or without one. A line without an amount shows as written instead.
 *
 * @param line - The line.
 * @param names - The products' names by id.
 * @param locale - The household's language, which joins several names.
 * @returns The name.
 */
export function lineName(
  line: Ingredient,
  names: ReadonlyMap<string, string>,
  locale = "en",
): string {
  const products = lineProducts(line);
  const named = products.flatMap((id) => {
    const name = names.get(id);
    return name === undefined ? [] : [name];
  });
  if (named.length === 0 || named.length < products.length) return line.name;
  if (named.length === 1) return named[0] ?? line.name;
  return joinParts(named, line.either === true ? "or" : "and", locale);
}

/**
 * An ingredient for a different number of servings: its quantity, and the top of its range, times the factor. The
 * name, unit, and note stay; an ingredient without a quantity ("salt to taste") stays as it is.
 *
 * @param ingredient - As the recipe has it.
 * @param factor - The servings chosen over the recipe's own, such as 2 for 8 servings of a recipe for 4.
 * @returns The scaled ingredient.
 */
export function scaledIngredient(ingredient: Ingredient, factor: number): Ingredient {
  return { ...ingredient, ...scaleQuantity(ingredient.qty, ingredient.qtyMax, factor) };
}

/** Plurals the key rules (`singular`) cut to another word, which is fine in a key but not on screen: a "chilly". */
const SHOWN_SINGULAR: Readonly<Record<string, string>> = { chillies: "chilli", chilies: "chili" };

/**
 * A name with its last word made singular, keeping the word's capitals: "Lemons" is "Lemon", "cherry tomatoes" is
 * "cherry tomato", and "Berries" is "Berry".
 *
 * @param name - The name as shown.
 * @returns The name in the singular; as it is when its last word isn't a plural the rules know.
 */
function singularName(name: string): string {
  const last = /\p{L}+$/u.exec(name);
  if (last === null) return name;
  const word = last[0];
  const lower = word.toLowerCase();
  const one = SHOWN_SINGULAR[lower] ?? singular(lower);
  if (one === lower) return name;
  // Cut back as written where the singular is a beginning of the plural; otherwise "Leaves" is "Leaf", capitalised.
  const shown = lower.startsWith(one)
    ? word.slice(0, one.length)
    : word === lower
      ? one
      : `${one.charAt(0).toUpperCase()}${one.slice(1)}`;
  return `${name.slice(0, last.index)}${shown}`;
}

/**
 * The name a line shows at the servings chosen: {@link lineName}'s, made singular when scaling takes a count of
 * several, with no unit, down to one or less, so half of "2 lemons" is "1 lemon" and a quarter "½ lemon", not "1
 * lemons". A unit carries the plural itself ("1 can tomatoes"), a line written as one or less is left as its writer
 * had it, and a line naming several products keeps their names, whose last alone could be made singular.
 *
 * @param line - The line as the recipe has it.
 * @param factor - The servings chosen over the recipe's own.
 * @param names - The products' names by id.
 * @param locale - The household's language, which joins several names.
 * @returns The name.
 */
export function scaledLineName(
  line: Ingredient,
  factor: number,
  names: ReadonlyMap<string, string>,
  locale = "en",
): string {
  const name = lineName(line, names, locale);
  if (line.unit !== null || line.qty === null || lineProducts(line).length > 1) return name;
  const scaled = scaleQuantity(line.qty, line.qtyMax, factor);
  const several = unitCount(line.qty, line.qtyMax) > 1;
  return several && unitCount(scaled.qty, scaled.qtyMax) === 1 ? singularName(name) : name;
}
