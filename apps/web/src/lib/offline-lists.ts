// offline-lists.ts: the lists as the screens show them: the server's board with the writes still waiting for the server
// folded in, in queue order, each changed row marked as waiting.

// It is computed from the queue rather than written into the cache, so writes restored after a reload show the same
// way, and a refetch can never flip a waiting change back (docs/decisions/228-offline-lists.md).
"use client";

import {
  assigneesOf,
  categorize,
  commentLinks,
  productKey,
  type AssigneeFields,
  type Temporal,
  type Aisle,
  type List,
  type ListComment,
  type ListItem,
  type ListItemMove,
  type ListItemUpdate,
  type ListUpdate,
  type NewList,
  type NewListComment,
  type NewListItem,
} from "@app/shared";
import type { MutationKey } from "@tanstack/react-query";
import { useListBoard, useProducts } from "./queries";
import { usePendingWrites, type PendingWrite } from "./offline-writes";
import { useNow } from "./use-now";

/** A comment as a screen shows it: waiting for the server while its own add is queued. */
export type ListCommentView = ListComment & { readonly pending?: true };

/** An item as a screen shows it: waiting for the server while a queued write changes it. */
export type ListItemView = Omit<ListItem, "comments"> & {
  readonly comments?: ListCommentView[] | undefined;
  readonly pending?: true;
};

/** A list as a screen shows it, with its items in board order. */
export type ListView = Omit<List, "items"> & {
  readonly items: readonly ListItemView[];
  readonly pending?: true;
};

/** The variables of each list write, as offline-writes-lists.ts queues them. */
export type ListWriteVariables =
  | { readonly listId: string; readonly body: NewListItem }
  | { readonly listId: string; readonly itemId: string; readonly body: ListItemUpdate }
  | { readonly listId: string; readonly itemId: string; readonly body: ListItemMove }
  | { readonly listId: string; readonly itemId: string }
  | {
      readonly listId: string;
      readonly itemId: string;
      readonly memberId: string | null;
      readonly body: NewListComment;
    }
  | { readonly listId: string; readonly itemId: string; readonly commentId: string }
  | {
      readonly listId: string;
      readonly itemIds: readonly string[];
      readonly items?: readonly ListItem[];
    }
  | { readonly body: NewList }
  | { readonly listId: string; readonly body: ListUpdate };

/**
 * The board with a list changed.
 *
 * @param board - The lists.
 * @param listId - The list.
 * @param change - From the list to what it becomes.
 * @returns The board; unchanged when the list isn't on it.
 */
function onList(
  board: readonly ListView[],
  listId: string,
  change: (list: ListView) => ListView,
): ListView[] {
  return board.map((list) => (list.id === listId ? change(list) : list));
}

/**
 * The board with one item changed, in its place: a comment leaves its item where it is and not waiting itself.
 *
 * @param board - The lists.
 * @param listId - The item's list.
 * @param itemId - The item.
 * @param change - From the item to what it becomes.
 * @returns The board; unchanged when the item isn't on it.
 */
function onItem(
  board: readonly ListView[],
  listId: string,
  itemId: string,
  change: (item: ListItemView) => ListItemView,
): ListView[] {
  return onList(board, listId, (list) => ({
    ...list,
    items: list.items.map((item) => (item.id === itemId ? change(item) : item)),
  }));
}

/**
 * A list's items in board order: unchecked ones in their order, then checked ones, last checked first; and its
 * unchecked count.
 *
 * @param list - The list, its items in any order.
 * @returns The list, its items in order.
 */
function ordered(list: ListView): ListView {
  const unchecked = list.items
    .filter((item) => !item.checked)
    .sort((a, b) => a.sortOrder - b.sortOrder || a.id.localeCompare(b.id));
  const checked = list.items
    .filter((item) => item.checked)
    .sort((a, b) =>
      a.checkedAt === null || b.checkedAt === null
        ? 0
        : b.checkedAt.epochMilliseconds - a.checkedAt.epochMilliseconds,
    );
  return { ...list, items: [...unchecked, ...checked], uncheckedCount: unchecked.length };
}

/**
 * Who a waiting write makes an item for, as the server will store it, in both of the item's fields.
 *
 * @param body - The write's body.
 * @returns The fields to spread over the item, or none for a write that leaves its people.
 */
function peopleFields(body: AssigneeFields): Partial<Pick<ListItem, "assigneeIds" | "assigneeId">> {
  const people = assigneesOf(body);
  return people === undefined ? {} : { assigneeIds: people, assigneeId: people[0] ?? null };
}

/** A product as the overlay finds it by a key. */
export interface CachedProduct {
  readonly id: string;
  readonly name: string;
  readonly category: Aisle | null;
  /** The store its items are added for (LST-9); missing or null for any. */
  readonly storeId?: string | null;
}

/** The pieces of the queue the overlay reads. */
interface Fold {
  /** The cached products, by every key that finds them (LST-10). */
  readonly products: ReadonlyMap<string, CachedProduct>;
  /** When a check made now happened, for its place among the checked items. */
  readonly now: Temporal.Instant;
}

/**
 * One write folded into the board.
 *
 * @param board - The board so far.
 * @param key - The write's mutation key.
 * @param variables - Its variables.
 * @param fold - The cached products, and now.
 * @returns The board after it.
 */
function applyWrite(
  board: readonly ListView[],
  key: MutationKey,
  variables: ListWriteVariables,
  fold: Fold,
): ListView[] {
  const [, entity, action] = key;
  if (entity === "list") {
    if (action === "create" && "body" in variables && !("listId" in variables)) {
      const { body } = variables;
      if (body.id === undefined || board.some((list) => list.id === body.id)) return [...board];
      const sortOrder = Math.max(-1, ...board.map((list) => list.sortOrder)) + 1;
      return [
        ...board,
        {
          ...body,
          id: body.id,
          isDefaultGrocery: false,
          sortOrder,
          uncheckedCount: 0,
          items: [],
          pending: true,
        },
      ];
    }
    if (action === "update" && "listId" in variables && "body" in variables) {
      const { sortOrder, ...fields } = variables.body as ListUpdate;
      const changed = onList(board, variables.listId, (list) => ({
        ...list,
        ...fields,
        pending: true,
      }));
      if (sortOrder === undefined) return changed;
      const moving = changed.find((list) => list.id === variables.listId);
      if (moving === undefined) return changed;
      const others = changed.filter((list) => list.id !== variables.listId);
      return [...others.slice(0, sortOrder), moving, ...others.slice(sortOrder)].map(
        (list, index) => ({
          ...list,
          sortOrder: index,
        }),
      );
    }
    return [...board];
  }
  if (!("listId" in variables)) return [...board];
  const { listId } = variables;
  switch (action) {
    case "create": {
      const { body } = variables as { body: NewListItem };
      if (body.id === undefined) return [...board];
      const { id } = body;
      return onList(board, listId, (list) => {
        if (list.items.some((item) => item.id === id)) return list;
        // Named and filed as the server will (its product's, LST-10), so the row doesn't jump when it lands; a name
        // no cached product has shows as typed, under the aisle a new product would take.
        const product =
          list.type === "grocery" ? fold.products.get(productKey(body.text)) : undefined;
        // As the server places it: one below the smallest key on the list, or 0 on an empty list.
        const item: ListItemView = {
          id,
          listId,
          text: body.text,
          quantity: body.quantity,
          unit: body.unit,
          // A product's category even when it has none (Other), as the server shows it; a new one's from the map.
          category:
            list.type === "grocery"
              ? product !== undefined
                ? product.category
                : categorize(body.text)
              : null,
          product: product === undefined ? null : { id: product.id, name: product.name },
          assigneeIds: [],
          assigneeId: null,
          ...peopleFields(body),
          checked: false,
          checkedAt: null,
          sortOrder:
            list.items.length === 0 ? 0 : Math.min(...list.items.map((row) => row.sortOrder)) - 1,
          recipeIds: [],
          dueDate: body.dueDate ?? null,
          dueTime: body.dueTime ?? null,
          note: body.note ?? null,
          // Left out, as quick add and the suggestions leave it, it is the product's store, as on the server (LST-9).
          storeId: body.storeId !== undefined ? body.storeId : (product?.storeId ?? null),
          pending: true,
        };
        return ordered({ ...list, items: [item, ...list.items] });
      });
    }
    case "update": {
      const { itemId, body } = variables as { itemId: string; body: ListItemUpdate };
      return onList(board, listId, (list) =>
        ordered({
          ...list,
          items: list.items.map((item) => {
            if (item.id !== itemId) return item;
            const checkedAt =
              body.checked === undefined
                ? item.checkedAt
                : body.checked
                  ? (item.checkedAt ?? fold.now)
                  : null;
            // A grocery item's new name with another key names that name's product, as on the server: a cached one's
            // name and category, or none yet and the category a new product would take.
            const renamed =
              list.type === "grocery" &&
              body.text !== undefined &&
              productKey(body.text) !== productKey(item.text);
            const product = renamed ? fold.products.get(productKey(body.text ?? "")) : undefined;
            return {
              ...item,
              ...body,
              ...(renamed
                ? {
                    product: product === undefined ? null : { id: product.id, name: product.name },
                    category:
                      product !== undefined ? product.category : categorize(body.text ?? item.text),
                  }
                : {}),
              ...peopleFields(body),
              checked: body.checked ?? item.checked,
              checkedAt,
              // Who checked a to-do (LST-8): the one a hold chose; a plain check keeps whoever it shows until the
              // server's answer names the default.
              checkedBy:
                body.checked === false
                  ? null
                  : body.checkedBy !== undefined
                    ? body.checkedBy
                    : (item.checkedBy ?? null),
              // As the server does: clearing a to-do's day clears its time.
              dueTime:
                body.dueDate === null
                  ? null
                  : body.dueTime !== undefined
                    ? body.dueTime
                    : item.dueTime,
              pending: true,
            };
          }),
        }),
      );
    }
    case "move": {
      const { itemId, body } = variables as { itemId: string; body: ListItemMove };
      return onList(board, listId, (list) => {
        const moving = list.items.find((item) => item.id === itemId);
        if (moving === undefined) return list;
        const others = list.items.filter((item) => item.id !== itemId && !item.checked);
        const after =
          body.afterId === null ? -1 : others.findIndex((item) => item.id === body.afterId);
        const before =
          body.beforeId === undefined
            ? -2
            : body.beforeId === null
              ? others.length
              : others.findIndex((item) => item.id === body.beforeId);
        const place =
          body.afterId === null ? 0 : after >= 0 ? after + 1 : before >= 0 ? before : null;
        if (place === null) return list;
        const below = others[place]?.sortOrder;
        const above = others[place - 1]?.sortOrder;
        const sortOrder =
          above === undefined
            ? (below ?? 1) - 1
            : below === undefined
              ? above + 1
              : (above + below) / 2;
        return ordered({
          ...list,
          items: list.items.map((item) =>
            item.id === itemId ? { ...item, sortOrder, pending: true } : item,
          ),
        });
      });
    }
    case "delete": {
      const { itemId } = variables as { itemId: string };
      return onList(board, listId, (list) =>
        ordered({ ...list, items: list.items.filter((item) => item.id !== itemId) }),
      );
    }
    case "clear-checked": {
      const ids = new Set((variables as { itemIds: readonly string[] }).itemIds);
      return onList(board, listId, (list) =>
        ordered({
          ...list,
          items: list.items.filter((item) => !(ids.has(item.id) && item.checked)),
        }),
      );
    }
    case "restore": {
      const { items = [] } = variables as { items?: readonly ListItem[] };
      return onList(board, listId, (list) => {
        const back = items.filter(
          (item) => item.listId === listId && !list.items.some((shown) => shown.id === item.id),
        );
        return ordered({
          ...list,
          items: [...list.items, ...back.map((item) => ({ ...item, pending: true as const }))],
        });
      });
    }
    case "add-comment": {
      const { itemId, memberId, body } = variables as {
        itemId: string;
        memberId: string | null;
        body: NewListComment;
      };
      const { id, text } = body;
      if (id === undefined) return [...board];
      return onItem(board, listId, itemId, (item) => {
        const comments = item.comments ?? [];
        if (comments.some((comment) => comment.id === id)) return item;
        const comment: ListCommentView = {
          id,
          memberId,
          text,
          createdAt: fold.now,
          links: commentLinks(text).map((url) => ({
            url,
            status: "waiting",
            title: null,
            description: null,
            siteName: null,
            image: null,
          })),
          pending: true,
        };
        return { ...item, comments: [...comments, comment] };
      });
    }
    case "delete-comment": {
      const { itemId, commentId } = variables as { itemId: string; commentId: string };
      return onItem(board, listId, itemId, (item) => ({
        ...item,
        comments: item.comments?.filter((comment) => comment.id !== commentId),
      }));
    }
    default:
      return [...board];
  }
}

/**
 * The board with the waiting writes folded in, in queue order.
 *
 * @param board - The lists as the server last answered.
 * @param writes - The list writes still waiting, in queue order.
 * @param now - Now, for items checked while waiting.
 * @param products - The cached products, by every key that finds them; none by default.
 * @returns The lists as the screens show them.
 */
export function applyPendingListWrites(
  board: readonly List[],
  writes: readonly PendingWrite<ListWriteVariables>[],
  now: Temporal.Instant,
  products: ReadonlyMap<string, CachedProduct> = new Map(),
): ListView[] {
  return writes.reduce<ListView[]>(
    (lists, write) => applyWrite(lists, write.key, write.variables, { products, now }),
    board.map((list) => ({ ...list })),
  );
}

/**
 * The lists as the screens show them: the cached board, with the writes still waiting folded in.
 *
 * @returns The lists, or undefined before the board has ever loaded; and whether it is loading.
 */
export function useListBoardView(): {
  readonly lists: ListView[] | undefined;
  readonly isPending: boolean;
} {
  const board = useListBoard();
  const cached = useProducts();
  const writes = usePendingWrites<ListWriteVariables>().filter(
    (write) => write.key[1] === "list" || write.key[1] === "list_item",
  );
  const now = useNow("UTC").toInstant();
  const products = new Map(
    (cached.data ?? []).flatMap((product) => product.keys.map((key) => [key, product] as const)),
  );
  return {
    lists:
      board.data === undefined
        ? undefined
        : applyPendingListWrites(board.data, writes, now, products),
    isPending: board.isPending,
  };
}
