// actions.ts: moving, deleting, restoring, and clearing list items.

// Like every item write, each runs read-committed under the list's row lock, and each is safe to replay in any order: a
// move is an intent, a delete of a deleted item does nothing, a restore brings items back in their places, and clearing
// names the items the screen showed (docs/decisions/225-moves-and-undo.md).

import { nowInstant, type ClearCheckedResponse, type ListItem } from "@app/shared";
import { recordAudit } from "../audit";
import { publishChange } from "../changes/notify";
import type { Db, Tx } from "../db";
import { fromInstant } from "../db/dates";
import { ITEM_INCLUDE, toListItem } from "../db/lists";
import { NotFoundError } from "../errors";
import { authorize } from "../permissions";
import type { Principal } from "../principal";
import { lockList } from "./board";
import { keyBetween, placeOf, type MoveIntent } from "./order";

/**
 * Moves an item among the list's unchecked items: right after one, right before another, or nowhere when both have
 * gone. It takes the midpoint between its new neighbours; when that gap is too small, the list's unchecked items are
 * renumbered 0, 1, 2… first.
 *
 * @param db - The database client.
 * @param principal - Anyone who may add list items, children and displays included.
 * @param listId - The list.
 * @param itemId - The item.
 * @param intent - Where it should go.
 * @returns The item afterwards (moved or not: a move always succeeds).
 * @throws ForbiddenError (`pin_required` on a display whose `editLists` is off); NotFoundError for a list or item that
 *   is missing or deleted.
 *
 * Side effects: writes `list_item`; publishes a `list_item` notice.
 */
export async function moveListItem(
  db: Db,
  principal: Principal,
  listId: string,
  itemId: string,
  intent: MoveIntent,
): Promise<ListItem> {
  authorize(principal, "lists.write");
  return db.$transaction(async (tx) => {
    await lockList(tx, listId);
    const item = await tx.listItem.findFirst({
      where: { id: itemId, listId, deletedAt: null },
      include: ITEM_INCLUDE,
    });
    if (item === null) throw new NotFoundError("There is no such item on this list.");
    let others = await unchecked(tx, listId, itemId);
    const place = placeOf(
      others.map((other) => other.id),
      intent,
    );
    if (place === null) return toListItem(item);
    let key = keyBetween(others[place - 1]?.sortOrder ?? null, others[place]?.sortOrder ?? null);
    if (key === null) {
      // NOTE: midpoints halve the gap each time, so repeated moves into one spot bring it under `MIN_GAP`;
      // renumbering spaces the list out again, after about twenty moves into the same gap.
      for (const [sortOrder, other] of others.entries()) {
        await tx.listItem.update({ where: { id: other.id }, data: { sortOrder } });
      }
      others = others.map((other, sortOrder) => ({ ...other, sortOrder }));
      key = keyBetween(others[place - 1]?.sortOrder ?? null, others[place]?.sortOrder ?? null) ?? 0;
    }
    const row = await tx.listItem.update({
      where: { id: itemId },
      data: { sortOrder: key },
      include: ITEM_INCLUDE,
    });
    await publishChange(tx, ["list_item"], [itemId]);
    return toListItem(row);
  });
}

/**
 * Deletes an item, softly, so it can be restored. A second delete of the same item does nothing.
 *
 * @param db - The database client.
 * @param principal - Anyone who may add list items.
 * @param listId - The list.
 * @param itemId - The item.
 * @throws ForbiddenError; NotFoundError for a missing or deleted list, or an item that was never on it.
 *
 * Side effects: writes `list_item` and `audit_log`; publishes a `list_item` notice.
 */
export async function deleteListItem(
  db: Db,
  principal: Principal,
  listId: string,
  itemId: string,
): Promise<void> {
  authorize(principal, "lists.write");
  await db.$transaction(async (tx) => {
    await lockList(tx, listId);
    const item = await tx.listItem.findFirst({ where: { id: itemId, listId } });
    if (item === null) throw new NotFoundError("There is no such item on this list.");
    if (item.deletedAt !== null) return;
    await tx.listItem.update({ where: { id: itemId }, data: { deletedAt: now() } });
    await recordAudit(tx, {
      principal,
      action: "list_item.delete",
      entity: "list_item",
      entityId: itemId,
      diff: { listId, text: item.text },
    });
    await publishChange(tx, ["list_item"], [itemId]);
  });
}

/**
 * Brings deleted items back, in the places they had: their sort keys never changed. Items already live, on another
 * list, or unknown are left alone, so an undo replayed does nothing more.
 *
 * @param db - The database client.
 * @param principal - Anyone who may add list items.
 * @param listId - The list.
 * @param itemIds - The items, as the undo names them.
 * @throws ForbiddenError; NotFoundError for a missing or deleted list.
 *
 * Side effects: writes `list_item` and `audit_log`; publishes a `list_item` notice.
 */
export async function restoreListItems(
  db: Db,
  principal: Principal,
  listId: string,
  itemIds: readonly string[],
): Promise<void> {
  authorize(principal, "lists.write");
  await db.$transaction(async (tx) => {
    await lockList(tx, listId);
    const deleted = await tx.listItem.findMany({
      where: { id: { in: [...itemIds] }, listId, deletedAt: { not: null } },
      select: { id: true },
    });
    const ids = deleted.map((row) => row.id);
    if (ids.length === 0) return;
    await tx.listItem.updateMany({ where: { id: { in: ids } }, data: { deletedAt: null } });
    await recordAudit(tx, {
      principal,
      action: "list_item.restore",
      entity: "list",
      entityId: listId,
      diff: { count: ids.length },
    });
    await publishChange(tx, ["list_item"], ids);
  });
}

/**
 * Clears checked items: those of the given ids that are still checked and live, so an item someone unchecked in the
 * meantime stays on the list. One audit row, with the count.
 *
 * @param db - The database client.
 * @param principal - Anyone who may add list items.
 * @param listId - The list.
 * @param itemIds - The checked items the screen showed.
 * @returns The ids cleared, for an undo.
 * @throws ForbiddenError; NotFoundError for a missing or deleted list.
 *
 * Side effects: writes `list_item` and `audit_log`; publishes a `list_item` notice.
 */
export async function clearCheckedItems(
  db: Db,
  principal: Principal,
  listId: string,
  itemIds: readonly string[],
): Promise<ClearCheckedResponse> {
  authorize(principal, "lists.write");
  return db.$transaction(async (tx) => {
    await lockList(tx, listId);
    const checked = await tx.listItem.findMany({
      where: { id: { in: [...itemIds] }, listId, deletedAt: null, checked: true },
      select: { id: true },
    });
    const clearedIds = checked.map((row) => row.id);
    if (clearedIds.length === 0) return { clearedIds };
    await tx.listItem.updateMany({ where: { id: { in: clearedIds } }, data: { deletedAt: now() } });
    await recordAudit(tx, {
      principal,
      action: "list.clear_checked",
      entity: "list",
      entityId: listId,
      diff: { count: clearedIds.length },
    });
    await publishChange(tx, ["list_item"], clearedIds);
    return { clearedIds };
  });
}

/**
 * The list's live unchecked items other than one, in their order.
 *
 * @param tx - The transaction.
 * @param listId - The list.
 * @param except - The item being moved.
 * @returns Their ids and keys.
 */
function unchecked(tx: Tx, listId: string, except: string) {
  return tx.listItem.findMany({
    where: { listId, deletedAt: null, checked: false, id: { not: except } },
    orderBy: [{ sortOrder: "asc" }, { id: "asc" }],
    select: { id: true, sortOrder: true },
  });
}

/**
 * Now, as a database timestamp.
 *
 * @returns The time.
 */
function now(): Date {
  return fromInstant(nowInstant());
}
