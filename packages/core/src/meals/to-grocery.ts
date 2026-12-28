// to-grocery.ts: adding a recipe's, a day's, or a week's ingredients to the grocery list.

// Lines merge into the list's unchecked items when they name the same product (or, without one, the same name) and
// their units add together, every item remembers the recipes it came from, and the merge runs under the list's row
// lock, so two adds at once never leave duplicates. A new item is for its product's store, and a merge leaves an
// item's store as it is (LST-9). Meals in hidden slots are never added (#234's rule)
// (docs/decisions/247-to-grocery.md, 429-recipe-products.md, 657-product-store.md).

import {
  categorize,
  planMerge,
  startOfWeek,
  unitCodeSchema,
  type MergeLine,
  type Temporal,
  type ToGrocery,
  type ToGroceryResult,
} from "@app/shared";
import { recordAudit } from "../audit";
import { publishChange } from "../changes/notify";
import type { Db, Tx } from "../db";
import { fromPlainDate } from "../db/dates";
import { readIngredients } from "../db/recipes";
import { readCommitted } from "../db/transaction";
import { ValidationFailedError } from "../errors";
import type { Prisma } from "../generated/prisma/client";
import { lockList } from "../lists/board";
import { authorize } from "../permissions";
import type { Principal } from "../principal";
import { findOrCreateNamed, type NamedProducts } from "../products/named";
import { visibleEntryWhere } from "./plan";

/** What a client is told when an add met a product edit at once, repeatedly, and has to be sent again. */
const RETRY = "The products changed just now; try adding again.";

/** A line to add, with the ingredient line it came from, which finds its product. */
type Line = MergeLine<string> & {
  readonly text: string;
  /** For a line naming a choice of products, the one chosen, by its place among them. */
  readonly part: number;
};

/** A recipe to add, and how much to scale it by. */
interface Portion {
  readonly recipe: {
    readonly id: string;
    readonly ingredients: Prisma.JsonValue;
    readonly servings: number;
  };
  readonly factor: number;
}

/**
 * The recipes a source names, each with its scale.
 *
 * @param db - The database client.
 * @param source - A recipe, a day, or a week.
 * @returns The portions: a recipe once per planned meal of it.
 * @throws ValidationFailedError `unknown_recipe` for a recipe that doesn't exist or is deleted.
 */
async function portionsOf(db: Db, source: ToGrocery["source"]): Promise<Portion[]> {
  const select = { id: true, ingredients: true, servings: true, deletedAt: true } as const;
  if (source.kind === "recipe") {
    const recipe = await db.recipe.findUnique({ where: { id: source.recipeId }, select });
    if (recipe?.deletedAt !== null) {
      throw new ValidationFailedError("There is no such recipe.", "unknown_recipe");
    }
    return [{ recipe, factor: (source.servings ?? recipe.servings) / recipe.servings }];
  }
  let from: Temporal.PlainDate;
  let days: number;
  if (source.kind === "day") {
    from = source.date;
    days = 1;
  } else {
    const household = await db.household.findFirst({ select: { weekStart: true } });
    from = startOfWeek(source.week, household?.weekStart ?? 1);
    days = 7;
  }
  const entries = await db.mealEntry.findMany({
    where: {
      ...visibleEntryWhere,
      date: { gte: fromPlainDate(from), lt: fromPlainDate(from.add({ days })) },
      recipe: { deletedAt: null },
    },
    include: { recipe: { select } },
    orderBy: [{ date: "asc" }, { slot: { sortOrder: "asc" } }, { createdAt: "asc" }],
  });
  return entries.flatMap((entry) =>
    entry.recipe === null ? [] : [{ recipe: entry.recipe, factor: 1 }],
  );
}

/**
 * The grocery lines a set of portions makes: each ingredient with a name, scaled (the upper bound of a range), less
 * the lines left out. A line's note, which says how it is prepared, stays with the recipe (MEAL-4).
 *
 * @param portions - The recipes and their scales.
 * @param exclude - The lines left out, by recipe and position.
 * @param choose - The part chosen of each line naming a choice, by recipe and position.
 * @returns The lines, each naming its recipe.
 */
function linesOf(
  portions: readonly Portion[],
  exclude: ToGrocery["exclude"],
  choose: ToGrocery["choose"],
): Line[] {
  const skipped = new Set((exclude ?? []).map((line) => `${line.recipeId}:${String(line.index)}`));
  const chosen = new Map(
    (choose ?? []).map((line) => [`${line.recipeId}:${String(line.index)}`, line.part]),
  );
  return portions.flatMap(({ recipe, factor }) =>
    readIngredients(recipe).flatMap((ingredient, index): Line[] => {
      if (ingredient.name.trim() === "" || skipped.has(`${recipe.id}:${String(index)}`)) return [];
      const qty = ingredient.qtyMax ?? ingredient.qty;
      return [
        {
          text: ingredient.text,
          name: ingredient.name,
          qty: qty === null ? null : qty * factor,
          unit: ingredient.unit,
          refs: [recipe.id],
          part: chosen.get(`${recipe.id}:${String(index)}`) ?? 0,
        },
      ];
    }),
  );
}

/**
 * The list to add to: the one named, or the default Grocery list.
 *
 * @param tx - The transaction.
 * @param listId - The list asked for, if any.
 * @returns Its id and type.
 * @throws ValidationFailedError `unknown_list` for a list that doesn't exist or is deleted, `no_grocery_list` when
 *   none was named and the household has no default one.
 */
async function targetList(
  tx: Tx,
  listId: string | undefined,
): Promise<{ id: string; type: string }> {
  const list = await tx.list.findFirst({
    where:
      listId === undefined
        ? { isDefaultGrocery: true, deletedAt: null }
        : { id: listId, deletedAt: null },
    select: { id: true, type: true },
  });
  if (list !== null) return list;
  throw listId === undefined
    ? new ValidationFailedError("The household has no grocery list.", "no_grocery_list")
    : new ValidationFailedError("There is no such list.", "unknown_list");
}

/**
 * Adds ingredients to a list.
 *
 * @param db - The database client.
 * @param principal - Whoever may add list items (`lists.write`): a child and a display with lists on too.
 * @param input - The source, the list, and the lines left out.
 * @returns The list, how many items were added and merged, and their ids.
 * @throws ForbiddenError; ValidationFailedError `unknown_recipe`, `unknown_list`, or `no_grocery_list`; ConflictError
 *   `retry` after repeated deadlocks with product edits.
 *
 * Side effects: writes `list_item`, `list_item_recipe`, and `audit_log` (`list.add_from_meals`), and on a grocery
 * list may write `product` and `product_key`; publishes `list_item` and `product` notices.
 */
export async function addMealsToGrocery(
  db: Db,
  principal: Principal,
  input: ToGrocery,
): Promise<ToGroceryResult> {
  authorize(principal, "lists.write");
  const lines = linesOf(await portionsOf(db, input.source), input.exclude, input.choose);
  const household = await db.household.findFirst({ select: { units: true } });
  const system = household?.units === "imperial" ? "imperial" : "metric";
  // Read committed, under the list's row lock: a second add waits here, then sees the first's items and merges into
  // them, instead of adding the same ingredients again.
  return readCommitted(db, RETRY, async (tx) => {
    const list = await targetList(tx, input.listId);
    await lockList(tx, list.id);
    const grocery = list.type === "grocery";
    // LST-10: on a grocery list each line names its product, found by its key as adding it by hand would, or made.
    // Keys move between live products only in a merge, which rewrites the lines too, so a line's key finds the
    // product it was saved with. Lock order: the products (for share, in id order) before any item row, as every
    // item write takes them; a merge or delete of one waits for this add.
    const named = grocery
      ? await findOrCreateNamed(
          tx,
          lines.map((line) => ({ text: line.text, category: categorize(line.text) })),
        )
      : new Map<string, NamedProducts>();
    // LST-12: a line naming several things is a line for each, named as the part is; one naming a choice, the part
    // chosen (the first unless another is).
    const parted = lines.flatMap((line): Line[] => {
      const found = named.get(line.text);
      if (found === undefined) return [{ ...line, productId: null }];
      const parts =
        found.joiner === "or" ? [found.parts[line.part] ?? found.parts[0]] : found.parts;
      return parts.flatMap((part) =>
        part === undefined
          ? []
          : [{ ...line, name: found.parts.length > 1 ? part.text : line.name, productId: part.id }],
      );
    });
    const productIds = [...named.values()].flatMap((found) => found.parts.map((part) => part.id));
    // Read under the products' locks, as an item added by hand reads its product's (`createListItem`).
    const stores = new Map(
      (
        await tx.product.findMany({
          where: { id: { in: productIds } },
          select: { id: true, storeId: true },
        })
      ).map((product) => [product.id, product.storeId]),
    );
    const unchecked = await tx.listItem.findMany({
      where: { listId: list.id, deletedAt: null, checked: false },
      orderBy: [{ sortOrder: "asc" }, { id: "asc" }],
      select: { id: true, text: true, quantity: true, unit: true, productId: true },
    });
    const plan = planMerge(
      unchecked.map((item) => {
        const unit = unitCodeSchema.safeParse(item.unit);
        return { ...item, unit: unit.success ? unit.data : null };
      }),
      parted,
      { system },
    );
    const links: { listItemId: string; recipeId: string }[] = [];
    for (const update of plan.updates) {
      await tx.listItem.update({
        where: { id: update.id },
        data: { quantity: update.quantity, unit: update.unit },
      });
      for (const recipeId of update.refs) links.push({ listItemId: update.id, recipeId });
    }
    // New items go on top, in the recipe's order, as an item typed in would.
    const first = await tx.listItem.aggregate({
      _min: { sortOrder: true },
      where: { listId: list.id, deletedAt: null },
    });
    const top = (first._min.sortOrder ?? 0) - plan.inserts.length;
    const added: string[] = [];
    for (const [index, line] of plan.inserts.entries()) {
      const row = await tx.listItem.create({
        data: {
          listId: list.id,
          // The name without its note: "garlic", never "garlic, minced" (MEAL-4).
          text: line.name.slice(0, 200),
          quantity: line.qty,
          unit: line.unit,
          // Shown from the product while it has one (LST-2); kept for when it hasn't.
          category: grocery ? categorize(line.name) : null,
          productId: line.productId ?? null,
          storeId: line.productId == null ? null : (stores.get(line.productId) ?? null),
          sortOrder: top + index,
        },
        select: { id: true },
      });
      added.push(row.id);
      for (const recipeId of line.refs) links.push({ listItemId: row.id, recipeId });
    }
    if (links.length > 0) await tx.listItemRecipe.createMany({ data: links, skipDuplicates: true });
    const itemIds = [...added, ...plan.updates.map((update) => update.id)];
    await recordAudit(tx, {
      principal,
      action: "list.add_from_meals",
      entity: "list",
      entityId: list.id,
      diff: { source: input.source.kind, added: added.length, merged: plan.updates.length },
    });
    if (itemIds.length > 0) {
      await publishChange(tx, named.size > 0 ? ["list_item", "product"] : ["list_item"], itemIds);
    }
    return { listId: list.id, added: added.length, merged: plan.updates.length, itemIds };
  });
}
