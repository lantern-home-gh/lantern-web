// stores.ts: the household's stores: listing them with their layouts, and an adult's adding, renaming, laying out, and
// deleting one (docs/decisions/451-stores.md).

import {
  AISLES,
  aisleSchema,
  nowInstant,
  type NewStore,
  type Store,
  type StoreAisle,
  type StoreLayout,
  type StoreUpdate,
} from "@app/shared";
import { recordAudit } from "../audit";
import { publishChange } from "../changes/notify";
import type { Db, Tx } from "../db";
import { fromInstant } from "../db/dates";
import { readCommitted } from "../db/transaction";
import { ConflictError, NotFoundError, ValidationFailedError } from "../errors";
import { authorize } from "../permissions";
import type { Principal } from "../principal";

/** What a client is told when a store's delete met other edits at once and has to be sent again. */
const RETRY = "Someone else changed the products just now; try again.";

/** A store row with its layout, as the mappers read it. */
interface StoreRow {
  readonly id: string;
  readonly name: string;
  readonly sortOrder: number;
  readonly layout: readonly { category: string; sortOrder: number; aisleLabel: string | null }[];
}

/** What every store read takes with it. */
const WITH_LAYOUT = { layout: { orderBy: { sortOrder: "asc" } } } as const;

/**
 * A layout as stored, complete: the categories in the store's order, then any it has no row for (one added to the
 * code since) in the default order, unlabelled; an aisle code no code knows is left out.
 *
 * @param rows - The store's rows, by place.
 * @returns Every category, in walking order.
 */
function layoutOf(rows: StoreRow["layout"]): StoreAisle[] {
  const known = rows.flatMap((row): StoreAisle[] => {
    const category = aisleSchema.safeParse(row.category);
    return category.success ? [{ category: category.data, aisleLabel: row.aisleLabel }] : [];
  });
  const placed = new Set(known.map((entry) => entry.category));
  return [
    ...known,
    ...AISLES.filter((category) => !placed.has(category)).map((category) => ({
      category,
      aisleLabel: null,
    })),
  ];
}

/**
 * A store row on the wire.
 *
 * @param row - The row with its layout.
 * @returns The store.
 */
function toStore(row: StoreRow): Store {
  return { id: row.id, name: row.name, sortOrder: row.sortOrder, layout: layoutOf(row.layout) };
}

/**
 * Writes a store's whole layout: the categories given in their order, a blank label as none, then the rest in the
 * default order, so every category has its row.
 *
 * @param tx - The transaction.
 * @param storeId - The store.
 * @param layout - The layout as written.
 *
 * Side effects: replaces the store's `store_category` rows.
 */
async function writeLayout(tx: Tx, storeId: string, layout: StoreLayout): Promise<void> {
  const given = new Set(layout.map((entry) => entry.category));
  const full = [
    ...layout.map((entry) => ({
      category: entry.category,
      aisleLabel: entry.aisleLabel === null || entry.aisleLabel === "" ? null : entry.aisleLabel,
    })),
    ...AISLES.filter((category) => !given.has(category)).map((category) => ({
      category,
      aisleLabel: null,
    })),
  ];
  await tx.storeCategory.deleteMany({ where: { storeId } });
  await tx.storeCategory.createMany({
    data: full.map((entry, sortOrder) => ({ storeId, ...entry, sortOrder })),
  });
}

/**
 * The household's live stores, in its order, each with its layout.
 *
 * @param db - The database client.
 * @param principal - Anyone in the household, or a display.
 * @returns The stores.
 * @throws ForbiddenError for a principal that can't read the household.
 */
export async function listStores(db: Db, principal: Principal): Promise<Store[]> {
  authorize(principal, "records.read");
  const rows = await db.store.findMany({
    where: { deletedAt: null },
    orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
    include: WITH_LAYOUT,
  });
  return rows.map(toStore);
}

/**
 * Adds a store after the others, laid out as given or in the default order.
 *
 * @param db - The database client.
 * @param principal - An adult or admin, or a display with an adult's PIN (`activities.write`).
 * @param input - Its name, and optionally its id and layout.
 * @returns The store.
 * @throws ForbiddenError; ConflictError `exists` for an id already used.
 *
 * Side effects: writes `store`, `store_category`, and `audit_log`; publishes a `store` notice.
 */
export async function createStore(db: Db, principal: Principal, input: NewStore): Promise<Store> {
  authorize(principal, "activities.write");
  return db.$transaction(async (tx) => {
    if (
      input.id !== undefined &&
      (await tx.store.findUnique({ where: { id: input.id } })) !== null
    ) {
      throw new ConflictError("A store with this id already exists.", "exists");
    }
    const last = await tx.store.aggregate({ _max: { sortOrder: true } });
    const store = await tx.store.create({
      data: {
        ...(input.id === undefined ? {} : { id: input.id }),
        name: input.name,
        sortOrder: (last._max.sortOrder ?? -1) + 1,
      },
    });
    await writeLayout(tx, store.id, input.layout ?? []);
    await recordAudit(tx, {
      principal,
      action: "store.create",
      entity: "store",
      entityId: store.id,
      diff: { name: store.name },
    });
    await publishChange(tx, ["store"], [store.id]);
    return toStore(
      await tx.store.findUniqueOrThrow({ where: { id: store.id }, include: WITH_LAYOUT }),
    );
  });
}

/**
 * Renames a store, lays it out again, or both; a layout replaces the whole of the old one.
 *
 * @param db - The database client.
 * @param principal - An adult or admin, or a display with an adult's PIN.
 * @param id - The store.
 * @param patch - The new name, layout, or both.
 * @returns The store afterwards.
 * @throws ForbiddenError; NotFoundError for an unknown or deleted store.
 *
 * Side effects: writes `store`, `store_category`, and `audit_log`; publishes a `store` notice.
 */
export async function updateStore(
  db: Db,
  principal: Principal,
  id: string,
  patch: StoreUpdate,
): Promise<Store> {
  authorize(principal, "activities.write");
  return db.$transaction(async (tx) => {
    // NOTE: the store's row locked first, so two saves of one store run one after the other. A layout is written as a
    // delete of every category and a fresh insert; unlocked, two saves both delete the old rows, both insert, and the
    // second insert hits the (store, category) key, a 500. Locked, the second waits, then deletes what the first wrote.
    // NO KEY UPDATE, as deleteStore's update takes, so an item or product pinning the store (`checkStore`'s FOR SHARE)
    // waits only for this save; nothing else is locked here, so it keeps the lists, store, products, items order.
    const live = await tx.$queryRaw<{ id: string }[]>`
      SELECT "id" FROM "store" WHERE "id" = ${id}::uuid AND "deleted_at" IS NULL FOR NO KEY UPDATE`;
    if (live.length === 0) throw new NotFoundError("There is no such store.");
    if (patch.name !== undefined) {
      await tx.store.update({ where: { id }, data: { name: patch.name } });
    }
    if (patch.layout !== undefined) await writeLayout(tx, id, patch.layout);
    await recordAudit(tx, {
      principal,
      action: "store.update",
      entity: "store",
      entityId: id,
      diff: { fields: Object.keys(patch) },
    });
    await publishChange(tx, ["store"], [id]);
    return toStore(await tx.store.findUniqueOrThrow({ where: { id }, include: WITH_LAYOUT }));
  });
}

/**
 * Checks that an item, or a product, can be for a store (LST-9): a live store of the household's, held until the write
 * commits.
 *
 * NOTE: `FOR SHARE` on the store's row, which `deleteStore` updates before it clears the store from its products and
 * frees its items. A delete that got there first makes this wait and then refuse; one that comes after waits for this
 * write, and then clears its product or frees its item too. So nothing is left for a deleted store.
 *
 * @param tx - The item or product write's transaction.
 * @param storeId - The store.
 * @throws ValidationFailedError `unknown_store` for a store that doesn't exist or was deleted.
 */
export async function checkStore(tx: Tx, storeId: string): Promise<void> {
  const rows = await tx.$queryRaw<{ id: string }[]>`
    SELECT "id" FROM "store" WHERE "id" = ${storeId}::uuid AND "deleted_at" IS NULL FOR SHARE`;
  if (rows.length === 0) {
    throw new ValidationFailedError("There is no such store.", "unknown_store");
  }
}

/**
 * Deletes a store. Soft, and its products and items are for any store from now on, so none drops out of a list shown
 * for another.
 *
 * @param db - The database client.
 * @param principal - Whoever may delete records (`records.delete`).
 * @param id - The store.
 * @throws ForbiddenError; NotFoundError for an unknown or already deleted store; ConflictError `retry` after repeated
 *   deadlocks with other edits.
 *
 * Side effects: writes `store`, `product`, `list_item`, and `audit_log`; publishes `store`, `product`, and `list_item`
 * notices.
 */
export async function deleteStore(db: Db, principal: Principal, id: string): Promise<void> {
  authorize(principal, "records.delete");
  // NOTE: read committed and run again on a deadlock, as product edits are: freeing the items locks their rows in scan
  // order, and a change of a product's store moving the same items can lock them in another.
  await readCommitted(db, RETRY, async (tx) => {
    const row = await tx.store.findUnique({ where: { id } });
    if (row?.deletedAt !== null) throw new NotFoundError("There is no such store.");
    // The store's row first: a write pinning an item or a product to the store holds it (`checkStore`), so this waits
    // for that write, and what is cleared next includes its item or product.
    await tx.store.update({ where: { id }, data: { deletedAt: fromInstant(nowInstant()) } });
    // Then its products, before the items: an add taking its product's store holds the product for share, so this
    // waits for that add, and the items freed next include the item it added (docs/decisions/657-product-store.md).
    // Locked in id order first, as adding meals and a merge lock several products, so this can't deadlock with them.
    await tx.$queryRaw`
      SELECT "id" FROM "product" WHERE "store_id" = ${id}::uuid ORDER BY "id" FOR NO KEY UPDATE`;
    await tx.product.updateMany({ where: { storeId: id }, data: { storeId: null } });
    await tx.listItem.updateMany({ where: { storeId: id }, data: { storeId: null } });
    await recordAudit(tx, {
      principal,
      action: "store.delete",
      entity: "store",
      entityId: id,
      diff: { name: row.name },
    });
    await publishChange(tx, ["store", "product", "list_item"], [id]);
  });
}
