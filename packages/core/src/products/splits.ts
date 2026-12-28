// splits.ts: splitting a product whose name is several things into a product for each part, moving every recipe
// line and list item that named it, and recording the name as split from then on.

import { aisleSchema, categorize, nowInstant, productKey, type SplitJoiner } from "@app/shared";
import { recordAudit } from "../audit";
import { publishChange } from "../changes/notify";
import type { Tx } from "../db";
import { fromInstant } from "../db/dates";
import { keyBetween } from "../lists/order";
import { actingMemberId, type Principal } from "../principal";
import { relinkLines } from "./line-links";
import { partItemId, type NamedPart } from "./named";
import { findOrCreateProduct, lockItemLists, lockProducts } from "./products";

/** A name read as several things: its parts as written, in order, and how they're joined. */
export interface ProductSplitInput {
  readonly parts: readonly string[];
  readonly joiner: SplitJoiner;
}

/**
 * The note an "or" item keeps for the parts it doesn't name: "or margarine", after any note of its own.
 *
 * @param note - The item's own note, or null.
 * @param others - The parts after the first.
 * @returns The note.
 */
export function choiceNote(note: string | null, others: readonly string[]): string {
  return [note, `or ${others.join(" or ")}`]
    .filter((part) => part !== null && part !== "")
    .join(", ")
    .slice(0, 2000);
}

/** What a later part's item copies from the item the name was on. */
export interface PartItemSource {
  readonly id: string;
  readonly listId: string;
  readonly sortOrder: number;
  readonly quantity: number | null;
  readonly unit: string | null;
  readonly note: string | null;
  /** The category a part's item takes when its product has none. */
  readonly category: string | null;
  readonly assigneeIds: readonly string[];
  readonly recipeIds: readonly string[];
}

/**
 * Adds an item for each later part of an "and" name just after the item the name is on, before the next item, with
 * its amount, note, people, and recipes, each in its product's category.
 *
 * @param tx - The transaction, holding the list.
 * @param source - The item the name is on, which the first part keeps.
 * @param parts - The later parts, in order.
 * @param options - The new items' store (`storeId`: the one given, or each product's own when absent), and whether
 *   their ids derive from the source's (`derive`), so a replayed add finds them.
 * @param options.storeId - The store, null for any.
 * @param options.derive - Whether the ids derive from the source's.
 * @returns The items added.
 *
 * Side effects: writes `list_item`, `list_item_assignee`, and `list_item_recipe`.
 */
export async function addPartItems(
  tx: Tx,
  source: PartItemSource,
  parts: readonly NamedPart[],
  options: { readonly storeId?: string | null; readonly derive?: boolean } = {},
): Promise<string[]> {
  if (parts.length === 0) return [];
  const products = new Map(
    (
      await tx.product.findMany({
        where: { id: { in: parts.map((part) => part.id) } },
        select: { id: true, category: true, storeId: true },
      })
    ).map((row) => [row.id, row]),
  );
  const next = await tx.listItem.findFirst({
    where: { listId: source.listId, deletedAt: null, sortOrder: { gt: source.sortOrder } },
    orderBy: { sortOrder: "asc" },
    select: { sortOrder: true },
  });
  const made: string[] = [];
  let after = source.sortOrder;
  for (const [index, part] of parts.entries()) {
    // Each part lands just after the one before it; a gap too small to split leaves it beside it.
    after = keyBetween(after, next?.sortOrder ?? null) ?? after;
    const product = products.get(part.id);
    const row = await tx.listItem.create({
      data: {
        ...(options.derive === true ? { id: partItemId(source.id, index + 1) } : {}),
        listId: source.listId,
        text: part.text.slice(0, 200),
        quantity: source.quantity,
        unit: source.unit,
        note: source.note,
        productId: part.id,
        category: product?.category ?? source.category,
        storeId: options.storeId !== undefined ? options.storeId : (product?.storeId ?? null),
        sortOrder: after,
        assignees: { create: source.assigneeIds.map((memberId) => ({ memberId })) },
        recipes: { create: source.recipeIds.map((recipeId) => ({ recipeId })) },
      },
      select: { id: true },
    });
    made.push(row.id);
  }
  return made;
}

/**
 * Replaces each unchecked item of a product with its parts' items: for "and", the item becomes the first part's and
 * {@link addPartItems} adds the others after it, in the item's store; for "or", the item becomes the first part's, the
 * others in its note. Checked and deleted items move to the first part.
 *
 * @param tx - The transaction, holding the items' lists and the product.
 * @param productId - The product split.
 * @param joiner - How the parts are joined.
 * @param parts - The parts with their products, each product once.
 * @returns The items written.
 */
async function splitItems(
  tx: Tx,
  productId: string,
  joiner: SplitJoiner,
  parts: readonly NamedPart[],
): Promise<string[]> {
  const [first, ...rest] = parts;
  if (first === undefined) return [];
  const category = (
    await tx.product.findUnique({ where: { id: first.id }, select: { category: true } })
  )?.category;
  const items = await tx.listItem.findMany({
    where: { productId, checked: false, deletedAt: null },
    include: { assignees: true, recipes: true },
    orderBy: { id: "asc" },
  });
  const written: string[] = [];
  for (const item of items) {
    await tx.listItem.update({
      where: { id: item.id },
      data: {
        text: first.text.slice(0, 200),
        productId: first.id,
        category: category ?? item.category,
        note:
          joiner === "or"
            ? choiceNote(
                item.note,
                rest.map((part) => part.text),
              )
            : item.note,
      },
    });
    written.push(item.id);
    if (joiner === "or") continue;
    const source = {
      ...item,
      assigneeIds: item.assignees.map((link) => link.memberId),
      recipeIds: item.recipes.map((link) => link.recipeId),
    };
    written.push(...(await addPartItems(tx, source, rest, { storeId: item.storeId })));
  }
  await tx.listItem.updateMany({ where: { productId }, data: { productId: first.id } });
  return written;
}

/**
 * Splits a product into one for each part (LST-12), inside the caller's transaction: Lantern's sure splits, the AI's,
 * and an adult's. Each part is found by its name or made, in the starter map's category or else the product's; every
 * recipe line naming the product names the parts instead, unchecked items are replaced by their parts' items, and the
 * product is deleted, its names taken off it first so a part can't find it. The name's `product_split` row says split
 * from then on, so a later line or item with it splits at once.
 *
 * Concurrency: the lists holding the product's unchecked items are locked first, then the product, as an item write
 * takes them; the parts are then found or made under share locks, as any write's are.
 *
 * @param tx - The transaction; read committed, as the product writes run.
 * @param actor - Who split it, for the audit log: an adult's principal, `system` for Lantern's rules, or `ai`.
 * @param productId - The product.
 * @param split - Its parts, two to five, and how they're joined.
 * @returns The parts' products, in order, each once.
 * @throws NotFoundError for an unknown or deleted product.
 *
 * Side effects: writes `product`, `product_key`, `product_split`, `list_item`, `recipe`, and `audit_log`; publishes
 * `product` and `list_item` notices, and `recipe` when lines moved.
 */
export async function splitProductIn(
  tx: Tx,
  actor: Principal | "system" | "ai",
  productId: string,
  split: ProductSplitInput,
): Promise<string[]> {
  await lockItemLists(tx, productId);
  const product = (await lockProducts(tx, productId)).get(productId);
  if (product === undefined) return [];
  await tx.productKey.deleteMany({ where: { productId } });
  const own = aisleSchema.safeParse(product.category);
  const parts: NamedPart[] = [];
  for (const text of split.parts) {
    const id = await findOrCreateProduct(
      tx,
      text,
      categorize(text) ?? (own.success ? own.data : null),
    );
    // Two parts can find one product ("salt and sea salt" after a merge); it's named once, by the first.
    if (id !== null && !parts.some((part) => part.id === id)) parts.push({ text, id });
  }
  const partIds = parts.map((part) => part.id);
  const recipes = await relinkLines(tx, productId, partIds, split.joiner === "or");
  const items = await splitItems(tx, productId, split.joiner, parts);
  await tx.product.update({
    where: { id: productId },
    data: { deletedAt: fromInstant(nowInstant()) },
  });
  const decided =
    actor === "system" || actor === "ai"
      ? { decidedById: null, decidedAt: null }
      : { decidedById: actingMemberId(actor), decidedAt: fromInstant(nowInstant()) };
  const verdict = { parts: [...split.parts], joiner: split.joiner, status: "split" as const };
  await tx.productSplit.upsert({
    where: { key: productKey(product.name) },
    create: {
      key: productKey(product.name),
      productId,
      ...verdict,
      judge: actor === "ai" ? "ai" : "rules",
      ...decided,
    },
    update: { productId, ...verdict, ...(actor === "ai" ? { judge: "ai" } : {}), ...decided },
  });
  await recordAudit(tx, {
    principal: actor,
    action: "product.split",
    entity: "product",
    entityId: productId,
    diff: { name: product.name, parts: [...split.parts], joiner: split.joiner, into: partIds },
  });
  await publishChange(
    tx,
    recipes.length > 0 ? ["product", "list_item", "recipe"] : ["product", "list_item"],
    [productId, ...partIds, ...items, ...recipes],
  );
  return partIds;
}
