// board.ts: the lists as every screen reads them: each list with its live items, unchecked ones in their order and
// checked ones after them, last checked first; and the row lock every item write takes first.

import { itemAssignees, type List } from "@app/shared";
import type { Db, Tx } from "../db";
import type { Prisma } from "../generated/prisma/client";
import { ITEM_INCLUDE, toList } from "../db/lists";
import { NotFoundError } from "../errors";
import { authorize } from "../permissions";
import type { Principal } from "../principal";

/** The order items are read in: unchecked ones first, in their order, then checked ones, the one checked last first. */
const ITEM_ORDER = [
  { checked: "asc" },
  { checkedAt: { sort: "desc", nulls: "last" } },
  { sortOrder: "asc" },
  { id: "asc" },
] as const satisfies readonly Prisma.ListItemOrderByWithRelationInput[];

/**
 * Every list, in order, with its items.
 *
 * @param db - The database client.
 * @param principal - Anyone in the household, or a display.
 * @returns The lists, without deleted lists or items.
 * @throws ForbiddenError for a principal that can't read the household.
 */
export async function listBoard(db: Db, principal: Principal): Promise<List[]> {
  authorize(principal, "records.read");
  const lists = await db.list.findMany({
    where: { deletedAt: null },
    orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
  });
  const items = await db.listItem.findMany({
    where: { deletedAt: null, listId: { in: lists.map((list) => list.id) } },
    // Ties (two items given the same place at once) by id, which is time-ordered; checked ones as the screen's
    // "Checked" section shows them.
    orderBy: [...ITEM_ORDER],
    include: ITEM_INCLUDE,
  });
  return lists.map((list) =>
    toList(
      list,
      items.filter((item) => item.listId === list.id),
    ),
  );
}

/**
 * Locks a list's row for the rest of the transaction, so writes to its items run one after another: two phones
 * adding at the same moment both land, in order, and an item can't be added to a list being deleted (LST-5).
 *
 * NOTE: a row lock in a read-committed transaction, not a serializable one: a serialization failure answers 409
 * `retry`, which a burst of adds from several devices would hit often, and each would cost the client a retry.
 *
 * @param tx - The transaction.
 * @param id - The list.
 * @throws NotFoundError for a list that doesn't exist or is deleted.
 */
export async function lockList(tx: Tx, id: string): Promise<void> {
  const rows = await tx.$queryRaw<{ id: string }[]>`
    SELECT "id" FROM "list" WHERE "id" = ${id}::uuid AND "deleted_at" IS NULL FOR UPDATE`;
  if (rows.length === 0) throw new NotFoundError("There is no such list.");
}

/**
 * One live list with its items, as the board shows it.
 *
 * @param tx - The transaction or client.
 * @param id - The list.
 * @returns The list.
 * @throws NotFoundError for a list that doesn't exist or is deleted.
 */
export async function readList(tx: Tx | Db, id: string): Promise<List> {
  const row = await tx.list.findFirst({ where: { id, deletedAt: null } });
  if (row === null) throw new NotFoundError("There is no such list.");
  const items = await tx.listItem.findMany({
    where: { listId: id, deletedAt: null },
    orderBy: [...ITEM_ORDER],
    include: ITEM_INCLUDE,
  });
  return toList(row, items);
}

/**
 * A list for export (LST-6): the list with its items, and the names of everyone its items are for.
 *
 * @param db - The database client.
 * @param principal - Anyone in the household, or a display.
 * @param id - The list.
 * @returns The list, and each person's name by member id, deactivated members' too.
 * @throws ForbiddenError for a principal that can't read the household; NotFoundError for an unknown or deleted list.
 */
export async function listForExport(
  db: Db,
  principal: Principal,
  id: string,
): Promise<{ readonly list: List; readonly memberNames: ReadonlyMap<string, string> }> {
  authorize(principal, "records.read");
  const list = await readList(db, id);
  const ids = [...new Set(list.items.flatMap((item) => itemAssignees(item)))];
  const members = await db.member.findMany({
    where: { id: { in: ids } },
    select: { id: true, name: true },
  });
  return { list, memberNames: new Map(members.map((member) => [member.id, member.name])) };
}
