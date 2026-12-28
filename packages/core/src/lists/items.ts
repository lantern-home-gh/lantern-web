// items.ts: adding, changing, and checking list items.

// Every write locks its list's row first and runs read-committed, so adds from several devices at once queue up and all
// land; and every write is safe to replay: an add with the same id is the same item, and a check sets a state rather
// than toggling it (docs/decisions/224-list-item-writes.md).

import {
  assigneesOf,
  nowInstant,
  categorize,
  productKey,
  type ListItem,
  type ListItemUpdate,
  type NewListItem,
  type Temporal,
} from "@app/shared";
import { publishChange } from "../changes/notify";
import type { Db, Tx } from "../db";
import { fromInstant, fromPlainDate, toPlainDate } from "../db/dates";
import { ITEM_INCLUDE, toListItem } from "../db/lists";
import { ConflictError, NotFoundError, ValidationFailedError } from "../errors";
import { getHouseholdSettings } from "../household/household";
import { checkMembers } from "../members/check";
import { authorize } from "../permissions";
import { matchCredits } from "../points/match";
import type { Principal } from "../principal";
import { findOrCreateNamed, type NamedProducts } from "../products/named";
import { findOrCreateProduct, lockItemProduct } from "../products/products";
import { addPartItems, choiceNote } from "../products/splits";
import { checkStore } from "../stores/stores";
import { lockList } from "./board";

/**
 * Adds an item at the top of a list's unchecked items, for any number of people on a to-do list (LST-8) and at most
 * one elsewhere (LST-2). On a grocery list it names its product (LST-10), found by its name or made with a category
 * from the starter map, and it is filed under the product's category (LST-2); it can be for one store (LST-9), and one
 * added without a store, as quick add and the suggestions add them, is for its product's (null is any store, whatever
 * the product's). Not audited: a grocery run is dozens of adds, and SPEC Section 10 asks for deletions and admin
 * actions (docs/decisions/218-m4-permissions.md).
 *
 * NOTE: a read-committed transaction under the list's row lock, not `serializable()`. Concurrent adds would conflict
 * as serialization failures, each answered 409 `retry` and resent by the queue; the lock queues them instead, so a
 * burst from several devices all lands on the first try (LST-5).
 *
 * @param db - The database client.
 * @param principal - Who adds it: anyone who may add list items, children and displays included (MEM-1).
 * @param listId - The list.
 * @param input - The item, and optionally its id, minted in the browser.
 * @returns The item, and whether this call created it: the same id on the same list answers with the item as it is,
 *   so a replay never adds it twice.
 * @throws ForbiddenError (`pin_required` on a display whose `editLists` is off); NotFoundError for an unknown or
 *   deleted list; ConflictError `exists` for an id used on another list or by a deleted item; ValidationFailedError
 *   `unknown_member` for a person who isn't an active member or is the contributor, `one_assignee` for several people
 *   on an item that isn't a to-do, `not_a_todo` for a due day or time on a list that isn't a to-do list or a note on
 *   one that is neither a to-do nor a grocery list, `time_without_date` for a due time without a day, `not_grocery`
 *   for a store on an item that isn't a grocery item, or `unknown_store` for a store that doesn't exist or was
 *   deleted.
 *
 * Side effects: writes `list_item` and `list_item_assignee`, and `product` and `product_key` for a new product;
 * publishes `list_item` and `product` notices.
 */
export async function createListItem(
  db: Db,
  principal: Principal,
  listId: string,
  input: NewListItem,
): Promise<{ readonly item: ListItem; readonly created: boolean }> {
  authorize(principal, "lists.write");
  return db.$transaction(async (tx) => {
    await lockList(tx, listId);
    if (input.id !== undefined) {
      const existing = await tx.listItem.findUnique({
        where: { id: input.id },
        include: ITEM_INCLUDE,
      });
      if (existing !== null) {
        if (existing.listId !== listId || existing.deletedAt !== null) {
          throw new ConflictError("An item with this id is somewhere else.", "exists");
        }
        return { item: toListItem(existing), created: false };
      }
    }
    const list = await tx.list.findUniqueOrThrow({ where: { id: listId }, select: { type: true } });
    const people = assigneesOf(input) ?? [];
    await checkAssignees(tx, list.type, people, []);
    const due = checkDue(list.type, {
      dueDate: input.dueDate ?? null,
      dueTime: input.dueTime ?? null,
    });
    const note = input.note ?? null;
    if (note !== null) checkNote(list.type);
    if (input.storeId != null) await checkItemStore(tx, list.type, input.storeId);
    // Lock order: the product before the item row, as a merge or delete locks its products and then their items. A
    // name that is several things (LST-12) is the first part's item, then the others' after it, or for a choice the
    // first's with the others in its note.
    const named =
      list.type === "grocery"
        ? (
            await findOrCreateNamed(tx, [{ text: input.text, category: categorize(input.text) }])
          ).get(input.text)
        : undefined;
    const [first, ...rest] = named?.parts ?? [];
    const text = rest.length > 0 && first !== undefined ? first.text.slice(0, 200) : input.text;
    const productId = first?.id ?? null;
    const storeId = input.storeId !== undefined ? input.storeId : await productStore(tx, productId);
    const row = await tx.listItem.create({
      include: ITEM_INCLUDE,
      data: {
        ...(input.id === undefined ? {} : { id: input.id }),
        listId,
        text,
        category: list.type === "grocery" ? categorize(text) : null,
        productId,
        quantity: input.quantity,
        unit: input.unit,
        assignees: { create: people.map((memberId) => ({ memberId })) },
        dueDate: due.dueDate === null ? null : fromPlainDate(due.dueDate),
        dueTime: due.dueTime,
        note:
          named?.joiner === "or"
            ? choiceNote(
                note,
                rest.map((part) => part.text),
              )
            : note,
        storeId,
        sortOrder: await topSortOrder(tx, listId),
      },
    });
    const parts =
      named?.joiner === "and"
        ? await addPartItems(tx, { ...row, assigneeIds: people, recipeIds: [] }, rest, {
            derive: true,
            ...(input.storeId === undefined ? {} : { storeId: input.storeId }),
          })
        : [];
    await publishChange(tx, productId === null ? ["list_item"] : ["list_item", "product"], [
      row.id,
      ...parts,
    ]);
    return { item: toListItem(row), created: true };
  });
}

/**
 * Changes an item: its text, quantity, unit, people (replaced as a whole), aisle, whether it is checked, a to-do's
 * due day and time, its note, or the store a grocery item is for (LST-9). Values are set, never toggled, so a replayed
 * check leaves the item checked; checking a checked item keeps its first checked time. Checking a to-do records who
 * did it (`checkerFor`), who gets a star for it while points are on (`matchTodoStars`). Clearing a due day clears its
 * time. On a grocery list (LST-10): a new name with another key names another product, never renaming its own;
 * checking it sets its product's last bought; and moving it to another aisle recategorizes its product, so every item
 * of it, on every list, moves too.
 *
 * @param db - The database client.
 * @param principal - Who changes it: anyone who may add list items; an aisle also needs `activities.write`, since it
 *   is an adult's recategorisation (LST-2).
 * @param listId - The list.
 * @param itemId - The item.
 * @param patch - The fields to change.
 * @returns The item afterwards.
 * @throws ForbiddenError (`forbidden` for a child, `pin_required` for a display, when the aisle changes; `forbidden`
 *   for a child whose check, uncheck, or Done by… would move another member's star while points are on); NotFoundError
 *   for an item that doesn't exist, is deleted, or is on another list; ValidationFailedError `unknown_member` (for a
 *   person not already on it, or a checker, who isn't an active member or is the contributor), `one_assignee`,
 *   `not_a_todo` (also for a checker on another kind of list), `checked_by_without_check`, `time_without_date`,
 *   `not_grocery`, or `unknown_store`, as for `createListItem`.
 *
 * Side effects: writes `list_item` and `list_item_assignee`, and `product` (and `product_key` for a new one) on a
 * grocery list; publishes a `list_item` notice, with `product` when a product was named, made, bought, or
 * recategorized; checking or unchecking a to-do with points on writes `point_entry` and publishes `points` notices.
 */
export async function updateListItem(
  db: Db,
  principal: Principal,
  listId: string,
  itemId: string,
  patch: ListItemUpdate,
): Promise<ListItem> {
  authorize(principal, "lists.write");
  if (patch.category !== undefined) authorize(principal, "activities.write");
  // Only a check or an uncheck can move a star, so only they read the switch (RWD-8).
  const pointsOn = patch.checked !== undefined && (await getHouseholdSettings(db)).points;
  return db.$transaction(async (tx) => {
    await lockList(tx, listId);
    const before = await liveItem(tx, listId, itemId);
    const { type } = await tx.list.findUniqueOrThrow({
      where: { id: listId },
      select: { type: true },
    });
    const people = assigneesOf(patch);
    if (people !== undefined) {
      const current = await tx.listItemAssignee.findMany({
        where: { listItemId: itemId },
        select: { memberId: true },
      });
      await checkAssignees(
        tx,
        type,
        people,
        current.map((link) => link.memberId),
      );
    }
    // Before any product or item lock, so it can't deadlock with a store's delete, which locks the store first.
    if (patch.storeId !== undefined && patch.storeId !== null) {
      await checkItemStore(tx, type, patch.storeId);
    }
    const checkedAt =
      patch.checked === undefined
        ? undefined
        : patch.checked
          ? (before.checkedAt ?? fromInstant(nowInstant()))
          : null;
    const checkedBy = await checkerFor(tx, principal, type, before, patch, people);
    // Who a to-do records gets its star, so changing who is crediting one member and taking from another: MEM-1's
    // activities.complete for each, which lets a child only for themselves. A child's Done by… naming a sibling, or
    // unchecking a sibling's to-do, moved stars between them (#1353).
    if (type === "todo" && pointsOn && checkedBy !== undefined) {
      const was = before.checked ? before.checkedByMemberId : null;
      // SECURITY: whoever the ledger credits for this to-do loses it when the star is matched (matchCredits), and that
      // can be someone the item no longer records: an uncheck while the list was another type, or while points were
      // off, clears the checker and leaves the star. A child retyped a list, unchecked a sibling's to-do, retyped it
      // back, and checked it to take the star, the stored checker by then null (#1761). So every holder losing it
      // counts, not only the stored checker.
      const losing = (await starHolders(tx, itemId)).filter((id) => id !== checkedBy);
      const changed = checkedBy !== was ? [checkedBy, was] : [];
      const touched = [...new Set([...changed, ...losing])]
        .filter((id): id is string => id !== null)
        .sort();
      for (const memberId of touched) authorize(principal, "activities.complete", { memberId });
      // Locked now, in id order, before the item's write takes a share lock on the checker through its foreign key,
      // which the star's appendPoints would then have to upgrade: two to-dos on different lists checked for one member
      // could deadlock that way (#1349).
      for (const memberId of touched) {
        await tx.$queryRaw`SELECT "id" FROM "member" WHERE "id" = ${memberId}::uuid FOR UPDATE`;
      }
    }
    const touchesDue = patch.dueDate !== undefined || patch.dueTime !== undefined;
    // Each rule is checked only for what the patch sends, so a list retyped from to-dos still takes a note.
    if (patch.note !== undefined && patch.note !== null) checkNote(type);
    const due = touchesDue
      ? checkDue(type, {
          dueDate:
            patch.dueDate !== undefined
              ? patch.dueDate
              : before.dueDate === null
                ? null
                : toPlainDate(before.dueDate),
          // Clearing the day clears its time: a time alone means nothing.
          dueTime:
            patch.dueDate === null
              ? null
              : patch.dueTime !== undefined
                ? patch.dueTime
                : before.dueTime,
        })
      : null;
    // The product first, then the item row: a merge or delete locks its products and then their items, so this
    // order can't deadlock with one (LST-10).
    const firstCheck = checkedAt !== undefined && checkedAt !== null && before.checkedAt === null;
    const link =
      type === "grocery"
        ? await productFor(tx, itemId, before, patch.text, patch.category, firstCheck)
        : { productId: undefined, used: null };
    const split =
      link.named === undefined
        ? undefined
        : {
            first: link.named.parts[0]?.text ?? before.text,
            others: link.named.parts.slice(1).map((part) => part.text),
            joiner: link.named.joiner,
          };
    if (link.used !== null && firstCheck) {
      // The first check's time, so a replay changes nothing.
      await tx.$executeRaw`
        UPDATE "product" SET "last_bought_at" = GREATEST("last_bought_at", ${checkedAt})
        WHERE "id" = ${link.used}::uuid`;
    }
    if (link.used !== null && patch.category !== undefined) {
      await tx.product.update({ where: { id: link.used }, data: { category: patch.category } });
    }
    const row = await tx.listItem.update({
      include: ITEM_INCLUDE,
      where: { id: itemId },
      data: {
        ...(patch.text === undefined ? {} : { text: patch.text }),
        ...(split === undefined
          ? {}
          : { text: split.first.slice(0, 200), category: categorize(split.first) }),
        ...(patch.quantity === undefined ? {} : { quantity: patch.quantity }),
        ...(patch.unit === undefined ? {} : { unit: patch.unit }),
        ...(patch.category === undefined ? {} : { category: patch.category }),
        ...(people === undefined
          ? {}
          : { assignees: { deleteMany: {}, create: people.map((memberId) => ({ memberId })) } }),
        ...(patch.checked === undefined
          ? {}
          : { checked: patch.checked, checkedAt, checkedByMemberId: checkedBy }),
        ...(patch.note === undefined ? {} : { note: patch.note }),
        ...(split?.joiner === "or"
          ? { note: choiceNote(patch.note !== undefined ? patch.note : before.note, split.others) }
          : {}),
        ...(patch.storeId === undefined ? {} : { storeId: patch.storeId }),
        // Only a change: writing back the id read above would undo a merge or delete committed since.
        ...(link.productId === undefined ? {} : { productId: link.productId }),
        ...(due === null
          ? {}
          : {
              dueDate: due.dueDate === null ? null : fromPlainDate(due.dueDate),
              dueTime: due.dueTime,
            }),
      },
    });
    // The later parts of an "and" name follow the item, in its store, for its people and recipes (LST-12).
    const parts =
      link.named?.joiner === "and"
        ? await addPartItems(
            tx,
            {
              ...row,
              assigneeIds: row.assignees.map((assignee) => assignee.memberId),
              recipeIds: row.recipes.map((recipe) => recipe.recipeId),
            },
            link.named.parts.slice(1),
            { storeId: row.storeId },
          )
        : [];
    if (type === "todo" && checkedBy !== undefined && pointsOn) {
      await matchTodoStars(tx, principal, row);
    }
    const entities: ("list_item" | "product")[] = ["list_item"];
    if (link.used !== null || link.productId !== undefined) entities.push("product");
    await publishChange(tx, entities, [itemId, ...parts]);
    return toListItem(row);
  });
}

/** The ledger's reference type for a to-do's star; its id is the item's. */
const TODO_REF = "todo";

/**
 * Who the ledger credits a to-do's star to now: every member whose entries for it don't net to nothing.
 *
 * @param tx - The caller's transaction.
 * @param itemId - The to-do.
 * @returns Their member ids.
 */
async function starHolders(tx: Tx, itemId: string): Promise<string[]> {
  const sums = await tx.pointEntry.groupBy({
    by: ["memberId"],
    where: { refType: TODO_REF, refId: itemId },
    _sum: { delta: true },
  });
  return sums.filter((sum) => (sum._sum.delta ?? 0) !== 0).map((sum) => sum.memberId);
}

/**
 * Brings a to-do's star to match its check (RWD-1): one star for whoever it records as having done it while it is
 * checked, and none for anyone else, appended or reversed to match. Nobody recorded, no star.
 *
 * Why stars are matched rather than added: a check is a state, so a replayed one (a retry, the offline queue) must
 * change nothing, an uncheck must take back only what was given, and Done by… naming someone else must move the star
 * rather than add a second. What the to-do has given each member is the sum of the ledger's entries for its reference
 * (`todo`, the item's id). Only this function writes them, under the list's row lock, so two writes to one to-do can't
 * both read the old sums. Deleting or clearing a done to-do leaves its star where it is: it was done.
 *
 * @param tx - The transaction, holding the list's lock.
 * @param principal - Who checked or unchecked it, named on the entries.
 * @param item - The to-do afterwards.
 * @param item.id - Its id.
 * @param item.text - Its text, kept as the entries' note, since the ledger outlives the to-do.
 * @param item.checkedByMemberId - Who it records as having done it, or null for an unchecked to-do or nobody.
 *
 * Side effects: appends `point_entry` rows through `matchCredits`, which locks each member's row and publishes a
 * `points` notice.
 */
async function matchTodoStars(
  tx: Tx,
  principal: Principal,
  item: { readonly id: string; readonly text: string; readonly checkedByMemberId: string | null },
): Promise<void> {
  await matchCredits(tx, principal, {
    refType: TODO_REF,
    refId: item.id,
    memberId: item.checkedByMemberId,
    target: 1,
    reason: "todo",
    note: item.text.slice(0, 200),
  });
}

/**
 * Who a check of an item records (LST-8): only a to-do has a checker. A check naming one (`checkedBy`, a hold's choice)
 * records it, even on a to-do already checked, so "Done by…" can change it; a check without one keeps a checked
 * to-do's checker, so a replay changes nothing, and otherwise records the signed-in member, or, for a display, the
 * to-do's one person (whoever unlocked it with a PIN didn't necessarily do it). An uncheck clears it.
 *
 * @param tx - The transaction, holding the list's lock.
 * @param principal - Who checks it.
 * @param type - The list's type.
 * @param before - The item as it was.
 * @param before.id - Its id.
 * @param before.checked - Whether it was checked.
 * @param before.checkedByMemberId - Who checked it.
 * @param patch - The change.
 * @param people - Everyone the patch makes it for, or undefined when it keeps them.
 * @returns The checker to store, or undefined when the patch doesn't check or uncheck.
 * @throws ValidationFailedError `checked_by_without_check` for a checker without `checked: true`, `not_a_todo` for one
 *   on another kind of list, or `unknown_member` for one who isn't an active member, or is the contributor.
 */
async function checkerFor(
  tx: Tx,
  principal: Principal,
  type: string,
  before: {
    readonly id: string;
    readonly checked: boolean;
    readonly checkedByMemberId: string | null;
  },
  patch: ListItemUpdate,
  people: readonly string[] | undefined,
): Promise<string | null | undefined> {
  if (patch.checkedBy !== undefined) {
    if (patch.checked !== true) {
      throw new ValidationFailedError("Only a check names who did it.", "checked_by_without_check");
    }
    if (type !== "todo") {
      throw new ValidationFailedError("Only a to-do records who checked it.", "not_a_todo");
    }
    if (patch.checkedBy !== null) await checkMembers(tx, [patch.checkedBy], { contributor: false });
    return patch.checkedBy;
  }
  if (patch.checked === undefined) return undefined;
  if (!patch.checked || type !== "todo") return null;
  if (before.checked) return before.checkedByMemberId;
  if (principal.kind === "user") return principal.memberId;
  const forWhom =
    people ??
    (
      await tx.listItemAssignee.findMany({
        where: { listItemId: before.id },
        select: { memberId: true },
      })
    ).map((link) => link.memberId);
  return forWhom.length === 1 ? (forWhom[0] ?? null) : null;
}

/**
 * Checks who an item would be for: any number of people on a to-do (LST-8), at most one on another list's item
 * (LST-2), and each one an active member other than the contributor, whose app is Photos alone (MEM-1), as a chore's
 * assignees are. A person already on the item stays after being deactivated, so a to-do of theirs can still be changed
 * without dropping them.
 *
 * @param tx - The transaction, holding the list's lock.
 * @param type - The list's type.
 * @param people - Everyone the item would be for, once each.
 * @param current - Who it is for now.
 * @throws ValidationFailedError `one_assignee` for several people on an item that isn't a to-do, or `unknown_member`
 *   for a new person who isn't an active member, or is the contributor.
 */
async function checkAssignees(
  tx: Tx,
  type: string,
  people: readonly string[],
  current: readonly string[],
): Promise<void> {
  if (type !== "todo" && people.length > 1) {
    throw new ValidationFailedError("Only a to-do is for several people.", "one_assignee");
  }
  const added = people.filter((id) => !current.includes(id));
  if (added.length > 0) await checkMembers(tx, added, { contributor: false });
}

/**
 * The store a product is always bought at (LST-9), for an item added without one. No store check is needed: the
 * caller holds the product for share, and a store's delete clears it from its products before it frees its items, so
 * a delete either went first, and this reads none, or waits for this write and then frees its item.
 *
 * @param tx - The transaction, holding the product's lock.
 * @param productId - The item's product, or null for none.
 * @returns The store, or null for any.
 */
async function productStore(tx: Tx, productId: string | null): Promise<string | null> {
  if (productId === null) return null;
  const product = await tx.product.findUnique({
    where: { id: productId },
    select: { storeId: true },
  });
  return product?.storeId ?? null;
}

/** A to-do's due day and its time as `HH:MM` (LST-8). */
interface DueFields {
  readonly dueDate: Temporal.PlainDate | null;
  readonly dueTime: string | null;
}

/**
 * Checks a to-do's due day and time as they would be stored: only a to-do list's items have them (LST-8), and a time
 * needs a day.
 *
 * @param type - The list's type.
 * @param due - The values the item would have.
 * @returns The same values.
 * @throws ValidationFailedError `not_a_todo` for either on another kind of list, or `time_without_date`.
 */
function checkDue(type: string, due: DueFields): DueFields {
  if (type !== "todo" && (due.dueDate !== null || due.dueTime !== null)) {
    throw new ValidationFailedError(
      "Only a to-do list's items have a due date or a time.",
      "not_a_todo",
    );
  }
  if (due.dueTime !== null && due.dueDate === null) {
    throw new ValidationFailedError("A due time needs a due date.", "time_without_date");
  }
  return due;
}

/**
 * Checks that an item may have a note: a to-do's (LST-8) or a grocery item's ("large", LST-10), not a generic list's.
 *
 * @param type - The list's type.
 * @throws ValidationFailedError `not_a_todo` on another kind of list.
 */
function checkNote(type: string): void {
  if (type !== "todo" && type !== "grocery") {
    throw new ValidationFailedError("Only a to-do's or a grocery item has a note.", "not_a_todo");
  }
}

/**
 * Checks that an item can be for a store: only a grocery item is (LST-9), and only for a live store.
 *
 * @param tx - The transaction, holding the list's lock.
 * @param type - The list's type.
 * @param storeId - The store.
 * @throws ValidationFailedError `not_grocery` on another kind of list, or `unknown_store` from `checkStore`.
 *
 * Side effects: holds the store's row until the transaction ends.
 */
async function checkItemStore(tx: Tx, type: string, storeId: string): Promise<void> {
  if (type !== "grocery") {
    throw new ValidationFailedError("Only a grocery item is for a store.", "not_grocery");
  }
  await checkStore(tx, storeId);
}

/**
 * The product a grocery item names after a change (LST-10), and the one this write uses. A new name with another key
 * names that name's product (or none, for a name with nothing to key on): editing a name never renames a product. For
 * a check or a move, the item's product is locked from the item's side, so one a merge moved meanwhile is the one
 * written; a product-less item being moved gets its product first.
 *
 * @param tx - The transaction, holding the list's lock.
 * @param itemId - The item.
 * @param before - The item as read.
 * @param before.text - Its text.
 * @param before.productId - Its product, or null.
 * @param text - The new text, if it changes.
 * @param category - The new category, if it changes.
 * @param firstCheck - Whether this checks it for the first time, which writes its product's last bought.
 * @returns `productId` to write on the item (undefined to leave it), `used`, the product this write changes, and
 *   `named` for a new name that is several things (LST-12), whose first part the item becomes; a rename that also
 *   checks or moves the item names one product, so no product is locked for share and then written.
 */
async function productFor(
  tx: Tx,
  itemId: string,
  before: { text: string; productId: string | null },
  text: string | undefined,
  category: ListItemUpdate["category"],
  firstCheck: boolean,
): Promise<{ productId: string | null | undefined; used: string | null; named?: NamedProducts }> {
  const writes = firstCheck || category !== undefined;
  const renamed = text !== undefined && productKey(text) !== productKey(before.text);
  if (renamed && !writes) {
    const named = (await findOrCreateNamed(tx, [{ text, category: categorize(text) }])).get(text);
    if (named !== undefined && named.parts.length > 1) {
      return { productId: named.parts[0]?.id ?? null, used: null, named };
    }
  }
  if (renamed || (before.productId === null && category !== undefined)) {
    const name = text ?? before.text;
    const id = await findOrCreateProduct(tx, name, categorize(name), writes ? "update" : "share");
    return { productId: id, used: writes ? id : null };
  }
  return { productId: undefined, used: writes ? await lockItemProduct(tx, itemId) : null };
}

/**
 * A live item of a list.
 *
 * @param tx - The transaction.
 * @param listId - The list.
 * @param itemId - The item.
 * @returns Its row.
 * @throws NotFoundError for an item that doesn't exist, is deleted, or is on another list.
 */
async function liveItem(tx: Tx, listId: string, itemId: string) {
  const row = await tx.listItem.findFirst({ where: { id: itemId, listId, deletedAt: null } });
  if (row === null) throw new NotFoundError("There is no such item on this list.");
  return row;
}

/**
 * The sort key that puts a new item above every live one: one less than the smallest, or 0 on an empty list.
 *
 * @param tx - The transaction, holding the list's lock, so no other add reads the same smallest key.
 * @param listId - The list.
 * @returns The key.
 */
async function topSortOrder(tx: Tx, listId: string): Promise<number> {
  const first = await tx.listItem.aggregate({
    _min: { sortOrder: true },
    where: { listId, deletedAt: null },
  });
  return first._min.sortOrder === null ? 0 : first._min.sortOrder - 1;
}
