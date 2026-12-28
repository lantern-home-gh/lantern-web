// products.ts: the household's products: finding or making one for a name inside another write, listing them, and an
// adult's rename, recategorization, change of store, merge, and delete.

import {
  aisleSchema,
  nowInstant,
  parseIngredientLine,
  productKey,
  Temporal,
  type Aisle,
  type Product,
  type ProductUpdate,
} from "@app/shared";
import { recordAudit } from "../audit";
import { publishChange } from "../changes/notify";
import type { Db, Tx } from "../db";
import { Prisma } from "../generated/prisma/client";
import { fromInstant, toInstant } from "../db/dates";
import { readCommitted } from "../db/transaction";
import { ConflictError, NotFoundError, ValidationFailedError } from "../errors";
import { householdToday, recipeHistories } from "../meals/history";
import { authorize } from "../permissions";
import type { Principal } from "../principal";
import { checkStore } from "../stores/stores";
import { relinkLines } from "./line-links";

/** What a client is told when an edit met another at once and has to be sent again. */
const RETRY = "Someone else changed the products just now; try again.";

/** The keys a product is sent with. */
const withKeys = { keys: { select: { key: true } } } as const;

/**
 * A product row on the wire; an aisle code no code knows reads as none.
 *
 * @param row - The row, with its keys.
 * @param row.id - Its id.
 * @param row.name - Its name.
 * @param row.category - Its aisle code, or null.
 * @param row.storeId - The store it is always bought at, or null for any.
 * @param row.lastBoughtAt - When an item for it was last checked off, or null.
 * @param row.keys - The names that find it.
 * @param used - The last day each product was used, from {@link lastUsed}.
 * @returns The product.
 */
function toProduct(
  row: {
    id: string;
    name: string;
    category: string | null;
    storeId: string | null;
    lastBoughtAt: Date | null;
    keys: readonly { key: string }[];
  },
  used: ReadonlyMap<string, Temporal.PlainDate>,
): Product {
  const category = aisleSchema.safeParse(row.category);
  return {
    id: row.id,
    name: row.name,
    category: category.success ? category.data : null,
    storeId: row.storeId,
    lastBoughtAt: row.lastBoughtAt === null ? null : toInstant(row.lastBoughtAt),
    lastUsedOn: used.get(row.id) ?? null,
    keys: row.keys.map((key) => key.key).sort(),
  };
}

/**
 * When products were last used (LST-10): the last day a live recipe naming one in its lines was made, as MEAL-3 counts
 * a recipe's (planned days that have passed, in shown slots, and the Made it log), worked out when read like a
 * recipe's own. A line taken out of a recipe no longer counts, and nor does a deleted recipe.
 *
 * @param db - The database client or transaction.
 * @param today - The household's today.
 * @param ids - Only these products; every one by default.
 * @returns The day for each product used at all.
 */
async function lastUsed(
  db: Db | Tx,
  today: Temporal.PlainDate,
  ids?: readonly string[],
): Promise<Map<string, Temporal.PlainDate>> {
  const only = ids === undefined ? Prisma.empty : Prisma.sql`AND p."productId" = ANY(${ids})`;
  // A line naming several products (LST-12) counts for each of them.
  const lines = await db.$queryRaw<{ recipeId: string; productId: string }[]>`
    SELECT DISTINCT r."id" AS "recipeId", p."productId"
    FROM (
      SELECT "id", "ingredients" FROM "recipe"
      WHERE "deleted_at" IS NULL AND jsonb_typeof("ingredients") = 'array'
    ) r CROSS JOIN LATERAL jsonb_array_elements(r."ingredients") AS l("line")
    CROSS JOIN LATERAL (
      SELECT jsonb_array_elements_text(l."line" -> 'productIds') AS "productId"
      WHERE jsonb_typeof(l."line" -> 'productIds') = 'array'
      UNION ALL
      SELECT l."line" ->> 'productId' WHERE jsonb_typeof(l."line" -> 'productIds') IS DISTINCT FROM 'array'
    ) p
    WHERE p."productId" IS NOT NULL ${only}`;
  const histories = await recipeHistories(
    db,
    [...new Set(lines.map((line) => line.recipeId))],
    today,
  );
  const used = new Map<string, Temporal.PlainDate>();
  for (const line of lines) {
    const made = histories.get(line.recipeId)?.lastMadeOn ?? null;
    if (made === null) continue;
    const known = used.get(line.productId);
    if (known === undefined || Temporal.PlainDate.compare(made, known) > 0) {
      used.set(line.productId, made);
    }
  }
  return used;
}

/**
 * How a write locks the product it finds: `share` while it only links the product, `update` when it will also write
 * the product (its category, its last bought), so it never takes a share lock and then upgrades it, which two writes
 * of the same product at once would deadlock on.
 */
export type ProductLock = "share" | "update";

/** The SQL for each lock, on the product row aliased `p`. */
const LOCKS: Readonly<Record<ProductLock, Prisma.Sql>> = {
  share: Prisma.sql`FOR SHARE OF p`,
  update: Prisma.sql`FOR NO KEY UPDATE OF p`,
};

/**
 * The live product a key finds, locked. Concurrency: a merge or delete of that product waits for this write to
 * commit, so its later statements see the item this write links, and a key never ends up on a deleted product. If the
 * product was merged or deleted while this waited, its row no longer matches, and the key, which the merge moved or
 * the delete dropped, is read again.
 *
 * @param tx - The transaction.
 * @param key - The key.
 * @param lock - How to lock it.
 * @returns The product's id, or null when no live product has the key.
 */
export async function liveOwner(
  tx: Tx,
  key: string,
  lock: ProductLock = "share",
): Promise<string | null> {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const rows = await tx.$queryRaw<{ id: string }[]>`
      SELECT p."id" FROM "product_key" k JOIN "product" p ON p."id" = k."product_id"
      WHERE k."key" = ${key} AND p."deleted_at" IS NULL ${LOCKS[lock]}`;
    if (rows[0] !== undefined) return rows[0].id;
    if ((await tx.productKey.findUnique({ where: { key } })) === null) return null;
  }
  return null;
}

/**
 * Gives a product a key unless another has it, with `ON CONFLICT DO NOTHING`: under read committed that waits for a
 * concurrent write of the same key instead of raising a unique violation, which would abort the caller's transaction.
 *
 * @param tx - The transaction.
 * @param key - The key.
 * @param productId - The product.
 * @returns Whether the key is the product's now.
 */
export async function claimKey(tx: Tx, key: string, productId: string): Promise<boolean> {
  const taken = await tx.$queryRaw<{ product_id: string }[]>`
    INSERT INTO "product_key" ("key", "product_id") VALUES (${key}, ${productId}::uuid)
    ON CONFLICT ("key") DO NOTHING RETURNING "product_id"`;
  if (taken.length > 0) return true;
  const owner = await tx.productKey.findUnique({ where: { key }, select: { productId: true } });
  return owner?.productId === productId;
}

/**
 * The product a name stands for, made if the household has none yet, inside the caller's write (an item added or
 * renamed, a recipe saved), which carries the permission (MEM-1: the product comes with the write).
 *
 * Concurrency (LST-5): the key is unique, so two devices adding the same new thing at once make one product. The
 * product row is written first and its key claimed with `ON CONFLICT DO NOTHING`; when another write claimed it
 * first, this one drops its own row and takes theirs.
 *
 * @param tx - The caller's transaction, at read committed.
 * @param text - The item's text or the ingredient line, as written; its amount, unit, and note are set aside.
 * @param category - The category a new product starts with (the starter map's, from the caller); ignored when the
 *   product exists.
 * @param lock - How to lock a product that exists: `update` when the caller will write it too.
 * @returns The product's id, or null for a name with nothing to key on.
 *
 * Side effects: may write `product` and `product_key`; publishes nothing, as the caller's notice covers it.
 */
export async function findOrCreateProduct(
  tx: Tx,
  text: string,
  category: Aisle | null,
  lock: ProductLock = "share",
): Promise<string | null> {
  const key = productKey(text);
  if (key === "") return null;
  const known = await liveOwner(tx, key, lock);
  if (known !== null) return known;
  const name = parseIngredientLine(text).name.trim().slice(0, 200);
  const made = await tx.product.create({ data: { name, category }, select: { id: true } });
  if (await claimKey(tx, key, made.id)) return made.id;
  // Another write made it first: theirs stands, and ours goes.
  await tx.product.delete({ where: { id: made.id } });
  return liveOwner(tx, key, lock);
}

/**
 * The live product an item names, locked for a write of it (its category, its last bought). Concurrency: read from the
 * item's side under the lock, so a merge or delete that moved the item meanwhile is seen: the lock waits for it, the
 * row no longer matches, and the item's product is read again.
 *
 * @param tx - The transaction, holding the item's list's lock.
 * @param itemId - The item.
 * @returns The product's id, or null for an item without one.
 */
export async function lockItemProduct(tx: Tx, itemId: string): Promise<string | null> {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const rows = await tx.$queryRaw<{ id: string }[]>`
      SELECT p."id" FROM "list_item" i JOIN "product" p ON p."id" = i."product_id"
      WHERE i."id" = ${itemId}::uuid AND p."deleted_at" IS NULL FOR NO KEY UPDATE OF p`;
    if (rows[0] !== undefined) return rows[0].id;
    const item = await tx.listItem.findUnique({
      where: { id: itemId },
      select: { productId: true },
    });
    if (item?.productId == null) return null;
  }
  return null;
}

/**
 * The live products for many names at once, as a list retyped to grocery needs (LST-10). Concurrency: the products
 * that exist are locked for share in one statement, in id order, as a merge locks its pair, and the missing ones are
 * made in key order, so two such writes, or one and a merge, can't deadlock.
 *
 * @param tx - The transaction.
 * @param names - The names, each with the category a new product starts with.
 * @returns Each name's product id by its key; a name with nothing to key on has none.
 *
 * Side effects: may write `product` and `product_key`.
 */
export async function findOrCreateProducts(
  tx: Tx,
  names: readonly { readonly text: string; readonly category: Aisle | null }[],
): Promise<Map<string, string>> {
  const byKey = new Map<string, { text: string; category: Aisle | null }>();
  for (const name of names) {
    const key = productKey(name.text);
    if (key !== "" && !byKey.has(key)) byKey.set(key, name);
  }
  const keys = [...byKey.keys()].sort();
  const found = new Map<string, string>();
  if (keys.length === 0) return found;
  const rows = await tx.$queryRaw<{ id: string; key: string }[]>`
    SELECT p."id", k."key" FROM "product_key" k JOIN "product" p ON p."id" = k."product_id"
    WHERE k."key" = ANY(${keys}) AND p."deleted_at" IS NULL ORDER BY p."id" FOR SHARE OF p`;
  for (const row of rows) found.set(row.key, row.id);
  for (const key of keys) {
    const name = byKey.get(key);
    if (found.has(key) || name === undefined) continue;
    const id = await findOrCreateProduct(tx, name.text, name.category);
    if (id !== null) found.set(key, id);
  }
  return found;
}

/**
 * The household's products, by name, each with when it was last used and the keys that find it, so a client can tell
 * which product holds a name (`productKey` is shared) and offer to merge into it.
 *
 * @param db - The database client.
 * @param principal - Anyone in the household, or a display.
 * @returns The live products.
 * @throws ForbiddenError for a principal that can't read the household.
 */
export async function listProducts(db: Db, principal: Principal): Promise<Product[]> {
  authorize(principal, "records.read");
  const rows = await db.product.findMany({
    where: { deletedAt: null },
    orderBy: { name: "asc" },
    include: withKeys,
  });
  const used = await lastUsed(db, await householdToday(db));
  return rows.map((row) => toProduct(row, used));
}

/**
 * Live products, locked for an edit in id order, so two edits of the same pair can't deadlock. Concurrency: a
 * concurrent merge or delete of one waits, then finds it gone and answers 404; an add holding one for share commits
 * first.
 *
 * @param tx - The transaction.
 * @param ids - The products.
 * @returns The rows, by id.
 * @throws NotFoundError for an unknown or deleted product.
 */
export async function lockProducts(tx: Tx, ...ids: string[]) {
  const locked = await tx.$queryRaw<{ id: string }[]>`
    SELECT "id" FROM "product" WHERE "id" = ANY(${ids}::uuid[]) AND "deleted_at" IS NULL
    ORDER BY "id" FOR UPDATE`;
  if (locked.length !== new Set(ids).size) throw new NotFoundError("There is no such product.");
  const rows = await tx.product.findMany({ where: { id: { in: ids } } });
  return new Map(rows.map((row) => [row.id, row]));
}

/**
 * Locks, in id order, the lists holding a product's unchecked items, which a change of its store moves (LST-9), before
 * the product is locked, as an item write takes its list before its product.
 *
 * @param tx - The transaction.
 * @param productId - The product.
 *
 * Side effects: holds the lists' rows `FOR UPDATE` until the transaction ends.
 */
export async function lockItemLists(tx: Tx, productId: string): Promise<void> {
  await tx.$queryRaw`
    SELECT "id" FROM "list" WHERE "id" IN (
      SELECT "list_id" FROM "list_item"
      WHERE "product_id" = ${productId}::uuid AND NOT "checked" AND "deleted_at" IS NULL)
    ORDER BY "id" FOR UPDATE`;
}

/**
 * Renames or recategorizes a product, or changes its store (LST-9). A new name becomes one of its keys, and its old
 * names keep finding it, so the next "scallions" added still lands on the product renamed "spring onions". A new store,
 * or none, moves every unchecked item of the product, on every list, to it or to any store; checked ones keep theirs.
 *
 * Concurrency (docs/decisions/657-product-store.md): a change of store locks the lists first, then the store, then the
 * product, the order every item write takes them in, and takes no list lock after that, so it can't deadlock with an
 * add. An add that put the product on another list meanwhile held the product for share, so it has committed by the
 * time this holds the product, and the move, a statement of its own, sees its item and takes that row's lock; an add
 * that comes after waits for the product and then takes its new store.
 *
 * @param db - The database client.
 * @param principal - An adult or admin, or a display with an adult's PIN.
 * @param id - The product.
 * @param patch - The new name, category, store, or several.
 * @returns The product afterwards.
 * @throws ForbiddenError; NotFoundError for an unknown product; ValidationFailedError `invalid_name` for a name with
 *   nothing to key on, or `unknown_store` for a store that doesn't exist or was deleted; ConflictError
 *   `product_exists` for a name that is already another product's (merge instead), or `retry` after repeated
 *   deadlocks with other edits.
 *
 * Side effects: writes `product`, `product_key`, `audit_log`, and `list_item` for a new store; a rename deletes the
 * product's open `product_split` proposal for its old name; publishes `product` and `list_item` notices.
 */
export async function updateProduct(
  db: Db,
  principal: Principal,
  id: string,
  patch: ProductUpdate,
): Promise<Product> {
  authorize(principal, "activities.write");
  const today = await householdToday(db);
  return readCommitted(db, RETRY, async (tx) => {
    const { storeId } = patch;
    if (storeId !== undefined) await lockItemLists(tx, id);
    // Held for share, as an item write holds it, so a delete of the store waits for this write and then clears it.
    if (storeId != null) await checkStore(tx, storeId);
    const before = (await lockProducts(tx, id)).get(id);
    if (patch.name !== undefined) {
      const key = productKey(patch.name);
      if (key === "") {
        throw new ValidationFailedError(
          "A product's name needs letters or digits.",
          "invalid_name",
        );
      }
      if (!(await claimKey(tx, key, id))) {
        throw new ConflictError(
          "Another product has that name; merge the two instead.",
          "product_exists",
        );
      }
      // A proposal to split its old name no longer fits it (LST-12): its parts were read from that name, and a Split
      // would record the verdict under this one. The next check reads the new name afresh.
      await tx.productSplit.deleteMany({
        where: { productId: id, status: "open", key: { not: key } },
      });
    }
    // Only a change moves items: a replay, or the store it has, leaves an item pinned elsewhere since where it is.
    if (storeId !== undefined && storeId !== before?.storeId) {
      await tx.listItem.updateMany({
        where: { productId: id, checked: false, deletedAt: null },
        data: { storeId },
      });
    }
    const row = await tx.product.update({
      where: { id },
      data: {
        ...(patch.name === undefined ? {} : { name: patch.name }),
        ...(patch.category === undefined ? {} : { category: patch.category }),
        ...(storeId === undefined ? {} : { storeId }),
      },
      include: withKeys,
    });
    await recordAudit(tx, {
      principal,
      action: "product.update",
      entity: "product",
      entityId: id,
      diff: {
        before: { name: before?.name, category: before?.category, storeId: before?.storeId },
        after: patch,
      },
    });
    // Items show their product's name and category, and a new store moves them, so the boards refresh too.
    await publishChange(tx, ["product", "list_item"], [id]);
    return toProduct(row, await lastUsed(tx, today, [id]));
  });
}

/**
 * Merges one product into another, which is kept with its own name, category, and store (LST-9; the moved items keep
 * the stores they are for): the merged product's items and recipe lines move to it, and so do its keys, so its names
 * find the kept one from now on; the later of the two last-bought times stays.
 *
 * @param db - The database client.
 * @param principal - An adult or admin, or a display with an adult's PIN.
 * @param id - The product merged, which goes.
 * @param into - The product kept.
 * @returns The kept product afterwards.
 * @throws ForbiddenError; NotFoundError for an unknown or deleted product; ValidationFailedError `same_product` for
 *   one into itself; ConflictError `retry` after repeated deadlocks with other edits.
 *
 * Side effects: as {@link mergeProductIn}.
 */
export async function mergeProducts(
  db: Db,
  principal: Principal,
  id: string,
  into: string,
): Promise<Product> {
  authorize(principal, "activities.write");
  if (id === into) {
    throw new ValidationFailedError("A product can't merge into itself.", "same_product");
  }
  const today = await householdToday(db);
  return readCommitted(db, RETRY, (tx) => mergeProductIn(tx, principal, id, into, today));
}

/**
 * The merge itself, inside the caller's transaction: {@link mergeProducts} for an adult, and the AI's merges of
 * products it is sure are the same (AI-7), which authorize nothing since no person asked.
 *
 * @param tx - The transaction; read committed, as {@link mergeProducts} runs it.
 * @param actor - Who merged, for the audit log: a principal, `system` for Lantern's rules (LST-11), or `ai`.
 * @param id - The product merged, which goes; never `into`.
 * @param into - The product kept.
 * @param today - The household's today, for the kept product's last use.
 * @returns The kept product afterwards.
 * @throws NotFoundError for an unknown or deleted product.
 *
 * Side effects: writes `list_item`, `recipe`, `product_key`, `product`, and `audit_log`; publishes `product` and
 * `list_item` notices, and `recipe` when lines moved.
 */
export async function mergeProductIn(
  tx: Tx,
  actor: Principal | "system" | "ai",
  id: string,
  into: string,
  today: Temporal.PlainDate,
): Promise<Product> {
  const rows = await lockProducts(tx, id, into);
  const merged = rows.get(id);
  const kept = rows.get(into);
  if (merged === undefined || kept === undefined) {
    throw new NotFoundError("There is no such product.");
  }
  await tx.listItem.updateMany({ where: { productId: id }, data: { productId: into } });
  const recipes = await relinkLines(tx, id, [into]);
  await tx.productKey.updateMany({ where: { productId: id }, data: { productId: into } });
  const later =
    merged.lastBoughtAt !== null &&
    (kept.lastBoughtAt === null || merged.lastBoughtAt > kept.lastBoughtAt)
      ? merged.lastBoughtAt
      : kept.lastBoughtAt;
  const row = await tx.product.update({
    where: { id: into },
    data: { lastBoughtAt: later },
    include: withKeys,
  });
  await tx.product.update({ where: { id }, data: { deletedAt: fromInstant(nowInstant()) } });
  await recordAudit(tx, {
    principal: actor,
    action: "product.merge",
    entity: "product",
    entityId: into,
    diff: { merged: { id, name: merged.name }, into: { id: into, name: kept.name } },
  });
  await publishChange(
    tx,
    recipes.length > 0 ? ["product", "list_item", "recipe"] : ["product", "list_item"],
    [id, into, ...recipes],
  );
  return toProduct(row, await lastUsed(tx, today, [into]));
}

/**
 * Deletes a product: its items and recipe lines keep their own text and lose the link, and its names stop finding
 * it, so a later add of one makes a product afresh.
 *
 * @param db - The database client.
 * @param principal - An adult or admin, or a display with an adult's PIN (MEM-1: "Delete … other records").
 * @param id - The product.
 * @throws ForbiddenError; NotFoundError for an unknown or deleted product; ConflictError `retry` after repeated
 *   deadlocks with other edits.
 *
 * Side effects: writes `list_item`, `recipe`, `product_key`, `product`, and `audit_log`; publishes `product` and
 * `list_item` notices, and `recipe` when lines lost it.
 */
export async function deleteProduct(db: Db, principal: Principal, id: string): Promise<void> {
  authorize(principal, "records.delete");
  await readCommitted(db, RETRY, async (tx) => {
    const row = (await lockProducts(tx, id)).get(id);
    // The items keep the category they showed, as their own now.
    await tx.listItem.updateMany({
      where: { productId: id },
      data: { productId: null, category: row?.category ?? null },
    });
    const recipes = await relinkLines(tx, id, null);
    await tx.productKey.deleteMany({ where: { productId: id } });
    await tx.product.update({ where: { id }, data: { deletedAt: fromInstant(nowInstant()) } });
    await recordAudit(tx, {
      principal,
      action: "product.delete",
      entity: "product",
      entityId: id,
      diff: { name: row?.name },
    });
    await publishChange(
      tx,
      recipes.length > 0 ? ["product", "list_item", "recipe"] : ["product", "list_item"],
      [id, ...recipes],
    );
  });
}
