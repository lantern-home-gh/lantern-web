// backfill.ts: the one-off run that gives a household from before products its products.

// Its grocery items, its recipes' lines, and its aisle keywords, with last bought from the items already checked off
// (docs/decisions/419-products-backfill.md).

import {
  aisleSchema,
  categorize,
  ingredientSchema,
  nowInstant,
  productKey,
  type Aisle,
} from "@app/shared";
import * as z from "zod";
import { publishChange } from "../changes/notify";
import type { Db } from "../db";
import { fromInstant } from "../db/dates";
import { readCommitted } from "../db/transaction";
import { NotFoundError } from "../errors";
import { lockList } from "../lists/board";
import { findOrCreateProduct, findOrCreateProducts } from "./products";

/** What a write met: a product edit at once, repeatedly. The run stops, and the next worker start tries again. */
const RETRY = "The products changed during the backfill.";

/** What one run did, for the worker's log. */
export interface BackfillCounts {
  /** Grocery items linked to a product. */
  readonly items: number;
  /** Recipes whose lines were linked. */
  readonly recipes: number;
  /** Aisle keywords that made a product or gave one its category. */
  readonly keywords: number;
  /** Products given a last-bought time from items already checked off. */
  readonly bought: number;
}

/**
 * The household's old aisle keywords (#445, #446 retired them), for `categorize`: an older household's lines are
 * filed by the rules it had when they were written.
 *
 * @param db - The database client.
 * @returns Each keyword's aisle, by comparison key.
 */
async function oldKeywords(db: Db): Promise<Map<string, Aisle | null>> {
  const rows = await db.aisleKeyword.findMany();
  return new Map(rows.map((row) => [row.keyword, aisleOf(row.category)]));
}

/**
 * An aisle code as stored, or none for one no code knows.
 *
 * @param category - The column.
 * @returns The aisle, or null.
 */
function aisleOf(category: string | null): Aisle | null {
  const aisle = aisleSchema.safeParse(category);
  return aisle.success ? aisle.data : null;
}

/**
 * Links each live grocery list's items that have no product, list by list under its lock, as a list retyped to
 * grocery does (#430): live ones, and cleared ones that were checked off, the record of what was bought, so last
 * bought counts them. A deleted item never checked off (a typo, something no longer needed) makes no product. A
 * product made here is named after the first item and takes that item's own category, so the board files it where it
 * was; an item whose name a product already has shows that product's category from now on. To-do and generic lists'
 * items stay text.
 *
 * @param db - The database client.
 * @returns How many items were linked.
 *
 * Side effects: writes `list_item`, `product`, and `product_key`; publishes `list_item` and `product` notices.
 */
async function linkItems(db: Db): Promise<number> {
  const lists = await db.list.findMany({
    where: { type: "grocery", deletedAt: null },
    select: { id: true },
  });
  let linked = 0;
  for (const list of lists) {
    try {
      linked += await readCommitted(db, RETRY, async (tx) => {
        await lockList(tx, list.id);
        const items = await tx.listItem.findMany({
          where: { listId: list.id, productId: null, OR: [{ deletedAt: null }, { checked: true }] },
          orderBy: [{ sortOrder: "asc" }, { id: "asc" }],
          select: { id: true, text: true, category: true },
        });
        // Lock order: the products (for share, in id order) before the item rows, as every item write takes them.
        const products = await findOrCreateProducts(
          tx,
          items.map((item) => ({ text: item.text, category: aisleOf(item.category) })),
        );
        const ids: string[] = [];
        for (const item of items) {
          const productId = products.get(productKey(item.text));
          if (productId === undefined) continue;
          await tx.listItem.update({ where: { id: item.id }, data: { productId } });
          ids.push(item.id);
        }
        if (ids.length > 0) await publishChange(tx, ["list_item", "product"], ids);
        return ids.length;
      });
    } catch (error) {
      // Deleted since it was listed: nothing to link.
      if (!(error instanceof NotFoundError)) throw error;
    }
  }
  return linked;
}

/**
 * Links the lines of every live recipe that name nothing yet, as saving the recipe would (#429), a new product taking
 * the aisle the household's old keywords or the starter map give it, as saving the recipe would have then. A recipe whose stored lines don't match their
 * schema is left as it is, since writing back what `readIngredients` reads from it would drop its sections; so is
 * one saved meanwhile, which linked its own lines.
 *
 * @param db - The database client.
 * @returns How many recipes were linked.
 *
 * Side effects: writes `recipe`, `product`, and `product_key`; publishes `recipe` and `product` notices.
 */
async function linkRecipes(db: Db): Promise<number> {
  const recipes = await db.recipe.findMany({
    where: { deletedAt: null },
    select: { id: true, ingredients: true, updatedAt: true },
  });
  const overrides = await oldKeywords(db);
  let linked = 0;
  for (const recipe of recipes) {
    const lines = z.array(ingredientSchema).safeParse(recipe.ingredients);
    if (!lines.success) continue;
    const unlinked = lines.data.filter(
      (line) => line.productId === null && productKey(line.text) !== "",
    );
    if (unlinked.length === 0) continue;
    linked += await readCommitted(db, RETRY, async (tx) => {
      // Lock order: the products before the recipe's row, as a save takes them.
      const products = await findOrCreateProducts(
        tx,
        unlinked.map((line) => ({ text: line.text, category: categorize(line.text, overrides) })),
      );
      const ingredients = lines.data.map((line) =>
        line.productId === null
          ? { ...line, productId: products.get(productKey(line.text)) ?? null }
          : line,
      );
      const { count } = await tx.recipe.updateMany({
        where: { id: recipe.id, updatedAt: recipe.updatedAt },
        data: { ingredients },
      });
      if (count > 0) await publishChange(tx, ["recipe", "product"], [recipe.id]);
      return count;
    });
  }
  return linked;
}

/**
 * Makes each aisle keyword a product, named after the keyword when nothing has it yet, with the keyword's category:
 * the household's own rule, set by moving an item or on the Grocery aisles page, so it wins over a category a
 * product took from an item or the starter map, and its names keep landing where the household put them.
 *
 * @param db - The database client.
 * @returns How many keywords made a product or changed one's category.
 *
 * Side effects: writes `product` and `product_key`; publishes `product` and `list_item` notices.
 */
async function absorbKeywords(db: Db): Promise<number> {
  const keywords = await db.aisleKeyword.findMany({ orderBy: { keyword: "asc" } });
  let absorbed = 0;
  for (const keyword of keywords) {
    const category = aisleOf(keyword.category);
    absorbed += await readCommitted(db, RETRY, async (tx) => {
      const before = await tx.productKey.findUnique({
        where: { key: productKey(keyword.keyword) },
      });
      // Locked for an update from the start, since its category may change.
      const id = await findOrCreateProduct(tx, keyword.keyword, category, "update");
      if (id === null) return 0;
      const product = await tx.product.findUniqueOrThrow({ where: { id } });
      if (before !== null && product.category === category) return 0;
      if (product.category !== category) {
        await tx.product.update({ where: { id }, data: { category } });
      }
      // Items show their product's category.
      await publishChange(tx, ["product", "list_item"], [id]);
      return 1;
    });
  }
  return absorbed;
}

/**
 * Sets each product's last bought from the items of it already checked off, cleared ones too, where that is later:
 * a check sets it from now on (#418), and before then a checked item was the only record of buying.
 *
 * @param db - The database client.
 * @returns How many products changed.
 *
 * Side effects: writes `product`; publishes a `product` notice.
 */
async function lastBought(db: Db): Promise<number> {
  return db.$transaction(async (tx) => {
    // One statement, locking each product as it writes it, with no share lock held to upgrade.
    const changed = await tx.$executeRaw`
      UPDATE "product" p SET "last_bought_at" = m."at", "updated_at" = now()
      FROM (
        SELECT "product_id", max("checked_at") AS "at" FROM "list_item"
        WHERE "product_id" IS NOT NULL AND "checked" AND "checked_at" IS NOT NULL
        GROUP BY "product_id"
      ) m
      WHERE p."id" = m."product_id" AND p."deleted_at" IS NULL
        AND (p."last_bought_at" IS NULL OR p."last_bought_at" < m."at")`;
    if (changed > 0) await publishChange(tx, ["product"], []);
    return changed;
  });
}

/**
 * Gives a household from before products its products, once (LST-10, #419): its grocery items (live, and cleared ones
 * checked off), then its live recipes' lines (both by `productKey`, as their writes do now), then its aisle keywords,
 * then last bought. A household made since products is born with them (`products_linked_at`'s default), so this does
 * nothing for it;
 * nor does it run again once done, because a product an adult deletes afterwards leaves its items and lines their own
 * text (LST-10), which a second run would link to a new product.
 *
 * Every step is idempotent and in its own transactions, so a run that stops partway (a deploy, a crash) is finished
 * by the next worker start, and two workers starting together do the same work twice, harmlessly. Unreadable lines
 * and names stay text.
 *
 * @param db - The database client.
 * @returns What it did, or null when there was nothing to do: no household yet, or one already done.
 *
 * Side effects: writes `list_item`, `recipe`, `product`, `product_key`, and `household`; publishes `list_item`,
 * `recipe`, and `product` notices.
 */
export async function backfillProducts(db: Db): Promise<BackfillCounts | null> {
  const household = await db.household.findFirst({
    select: { id: true, productsLinkedAt: true },
  });
  // No household yet, or one already done.
  if (household?.productsLinkedAt !== null) return null;
  // Items first, so the products they make take their names ("Eggs", not the keyword's "egg").
  const items = await linkItems(db);
  const recipes = await linkRecipes(db);
  const keywords = await absorbKeywords(db);
  const bought = await lastBought(db);
  await db.household.update({
    where: { id: household.id },
    data: { productsLinkedAt: fromInstant(nowInstant()) },
  });
  return { items, recipes, keywords, bought };
}
