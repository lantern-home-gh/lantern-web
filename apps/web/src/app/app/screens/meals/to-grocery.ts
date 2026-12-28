// to-grocery.ts: what adding meals to a grocery list will do, before it's done: the lines a recipe, a day, or a week
// makes, as the server makes them (packages/core/src/meals/to-grocery.ts), and how the ticked ones merge into the list.

import {
  isPantryStaple,
  lineProducts,
  planMerge,
  productKey,
  type ExistingItem,
  type Ingredient,
  type MergeLine,
  type UnitCode,
  type UnitSystem,
} from "@app/shared";

/** A recipe as the preview reads it. */
export interface PreviewRecipe {
  readonly id: string;
  readonly title: string;
  readonly servings: number;
  readonly ingredients: readonly Ingredient[];
}

/** A recipe added once at a scale: once per planned meal of it, or from its page at the servings shown. */
export interface Portion {
  readonly recipe: PreviewRecipe;
  readonly factor: number;
}

/** A planned meal, as far as the preview cares. */
export interface PreviewEntry {
  readonly slotId: string;
  readonly recipe: { readonly id: string; readonly deleted: boolean } | null;
}

/**
 * The portions a day's or week's meals make: each planned meal of a recipe once, at its own servings. Meals in slots
 * that aren't shown are left out, as the server leaves them out (#234), even from a week cached before a slot was
 * hidden; so are deleted recipes.
 *
 * @param entries - The meals.
 * @param recipes - Their recipes by id, as loaded.
 * @param visibleSlotIds - The slots the week shows.
 * @returns The portions, in the meals' order.
 */
export function portionsOf(
  entries: readonly PreviewEntry[],
  recipes: ReadonlyMap<string, PreviewRecipe>,
  visibleSlotIds: ReadonlySet<string>,
): Portion[] {
  return entries.flatMap((entry) => {
    if (entry.recipe === null || entry.recipe.deleted || !visibleSlotIds.has(entry.slotId)) {
      return [];
    }
    const recipe = recipes.get(entry.recipe.id);
    return recipe === undefined ? [] : [{ recipe, factor: 1 }];
  });
}

/** A line the preview offers: one ingredient of one recipe, over every portion of that recipe. */
export interface PreviewLine {
  /** `recipeId:index`, the server's key for leaving the line out. */
  readonly key: string;
  readonly recipeId: string;
  /** The ingredient's place in its recipe. */
  readonly index: number;
  readonly name: string;
  readonly qty: number | null;
  readonly unit: UnitCode | null;
  /** The product it names (LST-10), as saved or as its key finds one; null for none known. */
  readonly productId: string | null;
  /** Every product it names (LST-12), `productId` first; one or none for most lines. */
  readonly productIds: readonly string[];
  /** Whether it names a choice of its products ("butter or margarine"), one of which is added. */
  readonly either: boolean;
  readonly recipeTitle: string;
  /** A pantry staple, which starts unticked. */
  readonly staple: boolean;
}

/**
 * The products a line names: those it was saved with, or for a line saved before products, the one its key finds.
 *
 * @param ingredient - The line.
 * @param products - The cached products' ids by key.
 * @returns Its products, the first, and whether they're a choice.
 */
function linkedProducts(
  ingredient: Ingredient,
  products: ReadonlyMap<string, string>,
): Pick<PreviewLine, "productId" | "productIds" | "either"> {
  const saved = lineProducts(ingredient);
  const found = products.get(productKey(ingredient.text));
  const productIds = saved.length > 0 ? saved : found === undefined ? [] : [found];
  return { productId: productIds[0] ?? null, productIds, either: ingredient.either === true };
}

/**
 * The parts of a line that go to the list, as the server adds them (LST-12): each product of a line naming several,
 * the one chosen of a choice (the first unless another is), or the line's one product.
 *
 * @param line - The line.
 * @param chosen - The part chosen of each choice line, by its key.
 * @returns The products added, or one null for a line without one.
 */
export function addedProducts(
  line: PreviewLine,
  chosen: ReadonlyMap<string, number> = new Map(),
): (string | null)[] {
  if (line.productIds.length < 2) return [line.productId];
  if (!line.either) return [...line.productIds];
  return [line.productIds[chosen.get(line.key) ?? 0] ?? line.productIds[0] ?? null];
}

/**
 * The lines the portions make, as the server makes them: each ingredient with a name, at the top of its range, scaled,
 * and summed over its recipe's portions, in the recipes' order. Each names its product as the server finds it: the
 * one it was saved with, or, for a line saved before products, the one its key finds among those cached.
 *
 * @param portions - The recipes and their scales.
 * @param products - The cached products' ids by every key that finds them; none by default.
 * @returns The lines.
 */
export function previewLines(
  portions: readonly Portion[],
  products: ReadonlyMap<string, string> = new Map(),
): PreviewLine[] {
  const lines = new Map<string, PreviewLine>();
  for (const { recipe, factor } of portions) {
    recipe.ingredients.forEach((ingredient, index) => {
      if (ingredient.name.trim() === "") return;
      const key = `${recipe.id}:${String(index)}`;
      const top = ingredient.qtyMax ?? ingredient.qty;
      const qty = top === null ? null : top * factor;
      const seen = lines.get(key);
      lines.set(
        key,
        seen === undefined
          ? {
              key,
              recipeId: recipe.id,
              index,
              name: ingredient.name,
              qty,
              unit: ingredient.unit,
              ...linkedProducts(ingredient, products),
              recipeTitle: recipe.title,
              staple: isPantryStaple(ingredient.name),
            }
          : // The same ingredient again, from another planned meal of the recipe: one line, the amounts added.
            {
              ...seen,
              qty: seen.qty === null || qty === null ? (seen.qty ?? qty) : seen.qty + qty,
            },
      );
    });
  }
  return [...lines.values()];
}

/**
 * The lines ticked when the preview opens: all but the staples.
 *
 * @param lines - The lines.
 * @returns Their keys.
 */
export function initiallyTicked(lines: readonly PreviewLine[]): Set<string> {
  return new Set(lines.filter((line) => !line.staple).map((line) => line.key));
}

/** What a ticked line does: becomes an item, joins other lines in one, or adds to an item already on the list. */
export type LineFate =
  | { readonly kind: "new" }
  | { readonly kind: "combined" }
  | { readonly kind: "adds"; readonly to: string };

/** What adding the ticked lines does to the list. */
export interface GroceryPreview {
  /** Each ticked line's fate, by its key. */
  readonly fates: ReadonlyMap<string, LineFate>;
  /** How many items are new. */
  readonly added: number;
  /** How many items already on the list grow. */
  readonly merged: number;
}

/**
 * What adding the ticked lines would do, through the server's own merge (`planMerge`): lines of one product (or, without
 * one, one name) in units that add up become one, and each adds to the first unchecked item of it.
 *
 * @param lines - The lines.
 * @param ticked - The keys of those to add.
 * @param existing - The list's unchecked items.
 * @param system - The household's units.
 * @param parts - The part chosen of each choice line (`chosen`), and the products' names (`names`) for the parts of a
 *   line naming several, as the server names them.
 * @param parts.chosen - The part chosen of each choice line, by its key.
 * @param parts.names - The products' names by id.
 * @returns The preview; a line adding several items shows what its first one does.
 */
export function previewMerge(
  lines: readonly PreviewLine[],
  ticked: ReadonlySet<string>,
  existing: readonly ExistingItem[],
  system: UnitSystem,
  parts: {
    readonly chosen?: ReadonlyMap<string, number>;
    readonly names?: ReadonlyMap<string, string>;
  } = {},
): GroceryPreview {
  const incoming: MergeLine<string>[] = lines
    .filter((line) => ticked.has(line.key))
    .flatMap((line) =>
      addedProducts(line, parts.chosen).map((productId) => ({
        name:
          line.productIds.length > 1 && productId !== null
            ? (parts.names?.get(productId) ?? line.name)
            : line.name,
        qty: line.qty,
        unit: line.unit,
        refs: [line.key],
        productId,
      })),
    );
  const plan = planMerge(existing, incoming, { system });
  const textOf = new Map(existing.map((item) => [item.id, item.name ?? item.text]));
  const fates = new Map<string, LineFate>();
  for (const update of plan.updates) {
    for (const key of update.refs) {
      if (!fates.has(key)) fates.set(key, { kind: "adds", to: textOf.get(update.id) ?? "" });
    }
  }
  for (const insert of plan.inserts) {
    for (const key of insert.refs) {
      if (!fates.has(key)) {
        fates.set(key, insert.refs.length > 1 ? { kind: "combined" } : { kind: "new" });
      }
    }
  }
  return { fates, added: plan.inserts.length, merged: plan.updates.length };
}

/**
 * The lines left out, as the server takes them (`exclude`).
 *
 * @param lines - The lines.
 * @param ticked - The keys of those to add.
 * @returns The unticked ones, by recipe and place.
 */
export function excludeOf(
  lines: readonly PreviewLine[],
  ticked: ReadonlySet<string>,
): { recipeId: string; index: number }[] {
  return lines
    .filter((line) => !ticked.has(line.key))
    .map((line) => ({ recipeId: line.recipeId, index: line.index }));
}

/**
 * The parts chosen of the choice lines, as the server takes them (`choose`): only those that aren't the first.
 *
 * @param lines - The lines.
 * @param chosen - The part chosen of each choice line, by its key.
 * @returns Each choice by recipe, place, and part.
 */
export function chooseOf(
  lines: readonly PreviewLine[],
  chosen: ReadonlyMap<string, number>,
): { recipeId: string; index: number; part: number }[] {
  return lines.flatMap((line) => {
    const part = chosen.get(line.key) ?? 0;
    return line.either && part > 0 ? [{ recipeId: line.recipeId, index: line.index, part }] : [];
  });
}
