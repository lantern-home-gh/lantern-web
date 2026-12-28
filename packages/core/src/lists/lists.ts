// lists.ts: creating, changing, and deleting lists: new lists go last, a move renumbers the others, deletes are soft,
// and the default Grocery list always stays, as a grocery list.

// Built for replay: a list created again with the same id is the same list (docs/decisions/224-list-item-writes.md).

import {
  categorize,
  nowInstant,
  productKey,
  type List,
  type ListUpdate,
  type NewList,
} from "@app/shared";
import { recordAudit } from "../audit";
import { publishChange } from "../changes/notify";
import type { Db, Tx } from "../db";
import { fromInstant } from "../db/dates";
import { toList } from "../db/lists";
import { readCommitted, serializable } from "../db/transaction";
import { ConflictError, NotFoundError, ValidationFailedError } from "../errors";
import { authorize } from "../permissions";
import type { Principal } from "../principal";
import { findOrCreateProducts } from "../products/products";
import { lockList, readList } from "./board";

const RETRY = "Someone else changed the lists just now; try again.";

/**
 * Adds a list, after the others. An id minted in the browser makes a replay safe: the same id again answers with the
 * list as it is.
 *
 * @param db - The database client.
 * @param principal - Who adds it: anyone who may add list items, children and displays included (MEM-1).
 * @param input - The list, and optionally its id.
 * @returns The list, and whether this call created it (false for a replay).
 * @throws ForbiddenError (`pin_required` on a display whose `editLists` is off); ConflictError `exists` for an id
 *   that belongs to a deleted list.
 *
 * Side effects: writes `list` and `audit_log`; publishes a `list` notice.
 */
export async function createList(
  db: Db,
  principal: Principal,
  input: NewList,
): Promise<{ readonly list: List; readonly created: boolean }> {
  authorize(principal, "lists.write");
  return db.$transaction(async (tx) => {
    if (input.id !== undefined) {
      const existing = await tx.list.findUnique({ where: { id: input.id } });
      if (existing !== null) {
        if (existing.deletedAt !== null) {
          throw new ConflictError("A list with this id was deleted.", "exists");
        }
        return { list: await readList(tx, existing.id), created: false };
      }
    }
    const last = await tx.list.aggregate({ _max: { sortOrder: true }, where: { deletedAt: null } });
    const row = await tx.list.create({
      data: {
        ...(input.id === undefined ? {} : { id: input.id }),
        name: input.name,
        color: input.color,
        icon: input.icon,
        type: input.type,
        sortOrder: (last._max.sortOrder ?? -1) + 1,
      },
    });
    await recordAudit(tx, {
      principal,
      action: "list.create",
      entity: "list",
      entityId: row.id,
      diff: { name: row.name, type: row.type },
    });
    await publishChange(tx, ["list"], [row.id]);
    return { list: toList(row, []), created: true };
  });
}

/**
 * Changes a list. `sortOrder` is the position wanted among the live lists; the list moves there and the others are
 * renumbered from 0, so the order has no gaps or ties whatever the client sends. A list changed to grocery gives its
 * items products, and one changed from grocery takes them away (LST-10), with the stores they were for (LST-9).
 *
 * NOTE: the name, colour, icon, and type are changed read committed under the list's row lock, not in
 * `serializable()`: an add holds only that lock, so a serializable change of type could miss an item committed during
 * it, which would stay without a product on a grocery list. A move then runs in `serializable()` on its own, since it
 * renumbers every list; clients send a move alone.
 *
 * @param db - The database client.
 * @param principal - Who changes it: anyone who may add list items.
 * @param id - The list.
 * @param patch - The fields to change.
 * @returns The list afterwards.
 * @throws ForbiddenError; NotFoundError for an unknown or deleted list; ValidationFailedError `default_list` for
 *   giving the default Grocery list another type; ConflictError `retry` when concurrent changes kept colliding.
 *
 * Side effects: writes `list` and `audit_log`, and `list_item`, `product`, and `product_key` when the type changes to
 * or from grocery; publishes a `list` notice, with `list_item` and `product` then.
 */
export async function updateList(
  db: Db,
  principal: Principal,
  id: string,
  patch: ListUpdate,
): Promise<List> {
  authorize(principal, "lists.write");
  const fields = [patch.name, patch.color, patch.icon, patch.type].some(
    (value) => value !== undefined,
  );
  let list = !fields
    ? null
    : await readCommitted(db, RETRY, async (tx) => {
        await lockList(tx, id);
        const before = await liveList(tx, id);
        if (
          before.isDefaultGrocery === true &&
          patch.type !== undefined &&
          patch.type !== "grocery"
        ) {
          throw new ValidationFailedError(
            "The default Grocery list stays a grocery list.",
            "default_list",
          );
        }
        await tx.list.update({
          where: { id },
          data: {
            ...(patch.name === undefined ? {} : { name: patch.name }),
            ...(patch.color === undefined ? {} : { color: patch.color }),
            ...(patch.icon === undefined ? {} : { icon: patch.icon }),
            ...(patch.type === undefined ? {} : { type: patch.type }),
          },
        });
        const retyped =
          patch.type !== undefined &&
          patch.type !== before.type &&
          (patch.type === "grocery" || before.type === "grocery");
        if (retyped) await retypeItems(tx, id, patch.type === "grocery");
        const after = await readList(tx, id);
        await recordAudit(tx, {
          principal,
          action: "list.update",
          entity: "list",
          entityId: id,
          diff: { fields: Object.keys(patch), name: after.name },
        });
        await publishChange(tx, retyped ? ["list", "list_item", "product"] : ["list"], [id]);
        return after;
      });
  if (patch.sortOrder !== undefined) {
    const { sortOrder } = patch;
    list = await serializable(db, RETRY, async (tx) => {
      await liveList(tx, id);
      await moveList(tx, id, sortOrder);
      const after = await readList(tx, id);
      await recordAudit(tx, {
        principal,
        action: "list.update",
        entity: "list",
        entityId: id,
        diff: { fields: ["sortOrder"], name: after.name },
      });
      await publishChange(tx, ["list"], [id]);
      return after;
    });
  }
  return list ?? (await readList(db, id));
}

/**
 * Gives a list's items products, or takes them away, as its type changes to or from grocery (LST-10). Deleted items
 * too, so one restored later matches its list. A grocery item without a product, and every item elsewhere, has no
 * category of its own, and only a grocery item is for a store (LST-9).
 *
 * @param tx - The transaction, holding the list's lock.
 * @param listId - The list.
 * @param grocery - Whether it is a grocery list now.
 *
 * Side effects: writes `list_item`, and `product` and `product_key` for new products.
 */
async function retypeItems(tx: Tx, listId: string, grocery: boolean): Promise<void> {
  if (!grocery) {
    await tx.listItem.updateMany({
      where: { listId },
      data: { productId: null, category: null, storeId: null },
    });
    return;
  }
  const items = (
    await tx.listItem.findMany({ where: { listId }, select: { id: true, text: true } })
  ).map((item) => ({ ...item, category: categorize(item.text) }));
  // All at once, locked in id order and made in key order, so this can't deadlock with a merge or another retype.
  const products = await findOrCreateProducts(tx, items);
  for (const item of items) {
    const productId = products.get(productKey(item.text)) ?? null;
    await tx.listItem.update({
      where: { id: item.id },
      data: { productId, category: item.category },
    });
  }
}

/**
 * Deletes a list, softly: it and its items leave the board, and stay in the database until purged.
 *
 * @param db - The database client.
 * @param principal - Who deletes it: an adult or admin, or a display with an adult's PIN (`records.delete`).
 * @param id - The list.
 * @throws ForbiddenError; NotFoundError for an unknown or already deleted list; ValidationFailedError
 *   `default_list` for the default Grocery list, which always stays.
 *
 * Side effects: writes `list` and `audit_log`; publishes a `list` notice.
 */
export async function deleteList(db: Db, principal: Principal, id: string): Promise<void> {
  authorize(principal, "records.delete");
  await db.$transaction(async (tx) => {
    const before = await liveList(tx, id);
    if (before.isDefaultGrocery === true) {
      throw new ValidationFailedError("The default Grocery list can't be deleted.", "default_list");
    }
    await tx.list.update({
      where: { id },
      data: { deletedAt: fromInstant(nowInstant()) },
    });
    await recordAudit(tx, {
      principal,
      action: "list.delete",
      entity: "list",
      entityId: id,
      diff: { name: before.name },
    });
    await publishChange(tx, ["list"], [id]);
  });
}

/**
 * A live list's row.
 *
 * @param tx - The transaction.
 * @param id - The list.
 * @returns The row.
 * @throws NotFoundError for an unknown or deleted list.
 */
async function liveList(tx: Tx, id: string) {
  const row = await tx.list.findFirst({ where: { id, deletedAt: null } });
  if (row === null) throw new NotFoundError("There is no such list.");
  return row;
}

/**
 * Moves a list to a position among the live lists, renumbering them from 0.
 *
 * @param tx - The transaction.
 * @param id - The list.
 * @param position - Where it should go; past the end means last.
 *
 * Side effects: writes `list`.
 */
async function moveList(tx: Tx, id: string, position: number): Promise<void> {
  const rows = await tx.list.findMany({
    where: { deletedAt: null },
    orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
    select: { id: true },
  });
  const others = rows.map((row) => row.id).filter((other) => other !== id);
  const index = Math.min(position, others.length);
  const ordered = [...others.slice(0, index), id, ...others.slice(index)];
  for (const [sortOrder, listId] of ordered.entries()) {
    await tx.list.update({ where: { id: listId }, data: { sortOrder } });
  }
}
