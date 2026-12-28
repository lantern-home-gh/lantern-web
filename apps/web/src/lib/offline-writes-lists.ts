// offline-writes-lists.ts: list and item writes as queued writes: made offline they pause, replay in order after a
// reload, and show at once through the board's overlay (offline-lists.ts).

// Each request is built from its variables alone, so a write restored from IndexedDB sends exactly what was made; aisle
// changes and list deletes are online only, through useApiMutation (docs/decisions/228-offline-lists.md). The queue is
// offline-writes.ts.
"use client";

import type { QueryClient } from "@tanstack/react-query";
import {
  apiFetch,
  itemName,
  listCommentSchema,
  listItemMoveSchema,
  listItemSchema,
  listItemUpdateSchema,
  listSchema,
  listUpdateSchema,
  newListCommentSchema,
  newListItemSchema,
  newListSchema,
  newUuidv7,
  clearCheckedResponseSchema,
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
import * as z from "zod";
import { useApiMutation } from "./api-mutation";
import { requestRefresh } from "./change-stream";
import { QUEUED_DEFAULTS, sendQueued, useOfflineWrite, type Queued } from "./offline-writes";
import { queryKeys } from "./query-keys";

/** The list writes, by mutation key. These never change: a write queued under a key replays under it. */
export const LIST_WRITES = {
  createItem: ["offline-write", "list_item", "create"],
  updateItem: ["offline-write", "list_item", "update"],
  moveItem: ["offline-write", "list_item", "move"],
  deleteItem: ["offline-write", "list_item", "delete"],
  restoreItems: ["offline-write", "list_item", "restore"],
  clearChecked: ["offline-write", "list_item", "clear-checked"],
  addComment: ["offline-write", "list_item", "add-comment"],
  deleteComment: ["offline-write", "list_item", "delete-comment"],
  createList: ["offline-write", "list", "create"],
  updateList: ["offline-write", "list", "update"],
} as const;

interface ItemTarget {
  readonly listId: string;
  readonly itemId: string;
}
type CreateItemVariables = { readonly listId: string; readonly body: NewListItem } & Queued;
type UpdateItemVariables = ItemTarget & { readonly body: ListItemUpdate } & Queued;
type MoveItemVariables = ItemTarget & { readonly body: ListItemMove } & Queued;
type DeleteItemVariables = ItemTarget & Queued;
/** `items` are the rows restored, for the overlay to show before the server has them; only the ids are sent. */
type ItemsVariables = {
  readonly listId: string;
  readonly itemIds: readonly string[];
  readonly items?: readonly ListItem[];
} & Queued;
/** `memberId` is who wrote it, for the overlay to show before the server has it; only the body is sent. */
type AddCommentVariables = ItemTarget & {
  readonly memberId: string | null;
  readonly body: NewListComment;
} & Queued;
type DeleteCommentVariables = ItemTarget & { readonly commentId: string } & Queued;
type CreateListVariables = { readonly body: NewList } & Queued;
type UpdateListVariables = { readonly listId: string; readonly body: ListUpdate } & Queued;

/**
 * Changes the cached board.
 *
 * @param client - The query client.
 * @param change - From the board to what it becomes.
 */
function onBoard(client: QueryClient, change: (board: List[]) => List[]): void {
  const board = client.getQueryData<List[]>(queryKeys.lists.board);
  if (board !== undefined) client.setQueryData(queryKeys.lists.board, change(board));
}

/**
 * Puts the server's item into the cached board, in place of its waiting copy, so the row doesn't vanish between the
 * write leaving the queue and the board's refetch.
 *
 * @param client - The query client.
 * @param saved - The item as the server answered.
 */
function mergeItem(client: QueryClient, saved: ListItem): void {
  onBoard(client, (board) =>
    board.map((list) =>
      list.id !== saved.listId
        ? list
        : {
            ...list,
            items: [...list.items.filter((item) => item.id !== saved.id), saved],
          },
    ),
  );
}

/**
 * Takes items off the cached board.
 *
 * @param client - The query client.
 * @param listId - The list.
 * @param ids - The items.
 */
function dropItems(client: QueryClient, listId: string, ids: readonly string[]): void {
  const gone = new Set(ids);
  onBoard(client, (board) =>
    board.map((list) =>
      list.id !== listId
        ? list
        : { ...list, items: list.items.filter((item) => !gone.has(item.id)) },
    ),
  );
}

/**
 * Changes an item's comments on the cached board, so a comment neither vanishes nor comes back between its write
 * leaving the queue and the board's refetch.
 *
 * @param client - The query client.
 * @param target - The item.
 * @param change - From its comments to what they become.
 */
function onComments(
  client: QueryClient,
  target: ItemTarget,
  change: (comments: readonly ListComment[]) => ListComment[],
): void {
  onBoard(client, (board) =>
    board.map((list) =>
      list.id !== target.listId
        ? list
        : {
            ...list,
            items: list.items.map((item) =>
              item.id === target.itemId ? { ...item, comments: change(item.comments ?? []) } : item,
            ),
          },
    ),
  );
}

/**
 * Registers what each list write does, so a write restored from the offline cache can run after a reload. Called once
 * per query client, before the cache is restored.
 *
 * @param client - The query client.
 */
export function registerListWrites(client: QueryClient): void {
  // Every write ends by refetching the board, which also brings back what an overlay can't know (a restore's rows,
  // the server's places after a renumber); in one batch with the write's notice (`requestRefresh`).
  const settle = () => requestRefresh(client, [queryKeys.lists.all]);
  const path = (listId: string, ...rest: string[]) => ["/lists", listId, ...rest].join("/");
  client.setMutationDefaults<ListItem, Error, CreateItemVariables>(LIST_WRITES.createItem, {
    ...QUEUED_DEFAULTS,
    mutationFn: (v) =>
      sendQueued(v, ({ headers, signal }) =>
        apiFetch(listItemSchema, path(v.listId, "items"), {
          method: "POST",
          body: v.body,
          headers,
          signal,
        }),
      ),
    onSuccess: (saved) => {
      mergeItem(client, saved);
    },
    onSettled: settle,
  });
  client.setMutationDefaults<ListItem, Error, UpdateItemVariables>(LIST_WRITES.updateItem, {
    ...QUEUED_DEFAULTS,
    mutationFn: (v) =>
      sendQueued(v, ({ headers, signal }) =>
        apiFetch(listItemSchema, path(v.listId, "items", v.itemId), {
          method: "PATCH",
          body: v.body,
          headers,
          signal,
        }),
      ),
    onSuccess: (saved) => {
      mergeItem(client, saved);
    },
    onSettled: settle,
  });
  client.setMutationDefaults<ListItem, Error, MoveItemVariables>(LIST_WRITES.moveItem, {
    ...QUEUED_DEFAULTS,
    mutationFn: (v) =>
      sendQueued(v, ({ headers, signal }) =>
        apiFetch(listItemSchema, path(v.listId, "items", v.itemId, "move"), {
          method: "POST",
          body: v.body,
          headers,
          signal,
        }),
      ),
    onSuccess: (saved) => {
      mergeItem(client, saved);
    },
    onSettled: settle,
  });
  client.setMutationDefaults<undefined, Error, DeleteItemVariables>(LIST_WRITES.deleteItem, {
    ...QUEUED_DEFAULTS,
    mutationFn: (v) =>
      sendQueued(v, ({ headers, signal }) =>
        apiFetch(z.undefined(), path(v.listId, "items", v.itemId), {
          method: "DELETE",
          headers,
          signal,
        }),
      ),
    onSuccess: (_saved, v) => {
      dropItems(client, v.listId, [v.itemId]);
    },
    onSettled: settle,
  });
  client.setMutationDefaults<undefined, Error, ItemsVariables>(LIST_WRITES.restoreItems, {
    ...QUEUED_DEFAULTS,
    mutationFn: (v) =>
      sendQueued(v, ({ headers, signal }) =>
        apiFetch(z.undefined(), path(v.listId, "items", "restore"), {
          method: "POST",
          body: { itemIds: v.itemIds },
          headers,
          signal,
        }),
      ),
    onSettled: settle,
  });
  client.setMutationDefaults<{ clearedIds: string[] }, Error, ItemsVariables>(
    LIST_WRITES.clearChecked,
    {
      ...QUEUED_DEFAULTS,
      mutationFn: (v) =>
        sendQueued(v, ({ headers, signal }) =>
          apiFetch(clearCheckedResponseSchema, path(v.listId, "clear-checked"), {
            method: "POST",
            body: { itemIds: v.itemIds },
            headers,
            signal,
          }),
        ),
      onSuccess: (cleared, v) => {
        dropItems(client, v.listId, cleared.clearedIds);
      },
      onSettled: settle,
    },
  );
  client.setMutationDefaults<ListComment, Error, AddCommentVariables>(LIST_WRITES.addComment, {
    ...QUEUED_DEFAULTS,
    mutationFn: (v) =>
      sendQueued(v, ({ headers, signal }) =>
        apiFetch(listCommentSchema, path(v.listId, "items", v.itemId, "comments"), {
          method: "POST",
          body: v.body,
          headers,
          signal,
        }),
      ),
    onSuccess: (saved, v) => {
      onComments(client, v, (comments) => [
        ...comments.filter((comment) => comment.id !== saved.id),
        saved,
      ]);
    },
    onSettled: settle,
  });
  client.setMutationDefaults<undefined, Error, DeleteCommentVariables>(LIST_WRITES.deleteComment, {
    ...QUEUED_DEFAULTS,
    mutationFn: (v) =>
      sendQueued(v, ({ headers, signal }) =>
        apiFetch(z.undefined(), path(v.listId, "items", v.itemId, "comments", v.commentId), {
          method: "DELETE",
          headers,
          signal,
        }),
      ),
    onSuccess: (_saved, v) => {
      onComments(client, v, (comments) => comments.filter((comment) => comment.id !== v.commentId));
    },
    onSettled: settle,
  });
  client.setMutationDefaults<List, Error, CreateListVariables>(LIST_WRITES.createList, {
    ...QUEUED_DEFAULTS,
    mutationFn: (v) =>
      sendQueued(v, ({ headers, signal }) =>
        apiFetch(listSchema, "/lists", { method: "POST", body: v.body, headers, signal }),
      ),
    onSuccess: (saved) => {
      onBoard(client, (board) => [...board.filter((list) => list.id !== saved.id), saved]);
    },
    onSettled: settle,
  });
  client.setMutationDefaults<List, Error, UpdateListVariables>(LIST_WRITES.updateList, {
    ...QUEUED_DEFAULTS,
    mutationFn: (v) =>
      sendQueued(v, ({ headers, signal }) =>
        apiFetch(listSchema, path(v.listId), { method: "PATCH", body: v.body, headers, signal }),
      ),
    onSuccess: (saved) => {
      onBoard(client, (board) => board.map((list) => (list.id === saved.id ? saved : list)));
    },
    onSettled: settle,
  });
}

/**
 * A new item's body as it queues: checked as the API checks it, with an id minted here. NOTE: checked by encoding to
 * the wire form and decoding back, as meals' are (offline-writes-meals.ts), not by `parse` alone: a to-do's body holds
 * a decoded `Temporal.PlainDate`, which `parse` reads as wire text and refuses. The round trip also gives the canonical
 * body (trimmed, defaults).
 *
 * @param input - The item, without an id.
 * @returns The body to queue.
 * @throws ZodError for an item the API would refuse.
 */
export function newItemBody(input: Omit<NewListItem, "id">): NewListItem {
  return newListItemSchema.parse(newListItemSchema.encode({ ...input, id: newUuidv7() }));
}

/**
 * A change to an item as it queues, checked the same way as {@link newItemBody}.
 *
 * @param patch - The changed fields.
 * @returns The body to queue.
 * @throws ZodError for a change the API would refuse.
 */
export function itemPatchBody(patch: Omit<ListItemUpdate, "category">): ListItemUpdate {
  return listItemUpdateSchema.parse(listItemUpdateSchema.encode(patch));
}

/**
 * The queued list writes for a screen. Bodies are checked with the shared schemas before they queue, so a write that
 * could never land is refused at once instead of after a reconnect; new rows get ids minted here.
 *
 * @returns One function per write, each resolving once the write is saved or queued (`createList` with the new list's
 *   id), and whether one is under way.
 * @throws ZodError from a function given a body the API would refuse.
 */
export function useListWrites() {
  const createItem = useOfflineWrite<{ listId: string; body: NewListItem }>(LIST_WRITES.createItem);
  const updateItem = useOfflineWrite<ItemTarget & { body: ListItemUpdate }>(LIST_WRITES.updateItem);
  const moveItem = useOfflineWrite<ItemTarget & { body: ListItemMove }>(LIST_WRITES.moveItem);
  const deleteItem = useOfflineWrite<ItemTarget>(LIST_WRITES.deleteItem);
  const restoreItems = useOfflineWrite<{ listId: string; itemIds: string[]; items?: ListItem[] }>(
    LIST_WRITES.restoreItems,
  );
  const clearChecked = useOfflineWrite<{ listId: string; itemIds: string[] }>(
    LIST_WRITES.clearChecked,
  );
  const addComment = useOfflineWrite<
    ItemTarget & { memberId: string | null; body: NewListComment }
  >(LIST_WRITES.addComment);
  const deleteComment = useOfflineWrite<ItemTarget & { commentId: string }>(
    LIST_WRITES.deleteComment,
  );
  const createList = useOfflineWrite<{ body: NewList }>(LIST_WRITES.createList);
  const updateList = useOfflineWrite<{ listId: string; body: ListUpdate }>(LIST_WRITES.updateList);
  return {
    isPending: [
      createItem,
      updateItem,
      moveItem,
      deleteItem,
      restoreItems,
      clearChecked,
      addComment,
      deleteComment,
      createList,
      updateList,
    ].some((write) => write.isPending),
    addItem: (listId: string, input: Omit<NewListItem, "id">) => {
      const body = newItemBody(input);
      return createItem.mutateAsync({ listId, body, label: body.text });
    },
    updateItem: (item: ListItem, patch: Omit<ListItemUpdate, "category">) =>
      updateItem.mutateAsync({
        listId: item.listId,
        itemId: item.id,
        body: itemPatchBody(patch),
        label: patch.text ?? itemName(item),
      }),
    moveItem: (item: ListItem, intent: ListItemMove) =>
      moveItem.mutateAsync({
        listId: item.listId,
        itemId: item.id,
        body: listItemMoveSchema.parse(intent),
        label: itemName(item),
      }),
    deleteItem: (item: ListItem) =>
      deleteItem.mutateAsync({ listId: item.listId, itemId: item.id, label: itemName(item) }),
    restoreItems: (listId: string, items: ListItem[]) =>
      restoreItems.mutateAsync({
        listId,
        itemIds: items.map((item) => item.id),
        items,
        label: items[0] === undefined ? undefined : itemName(items[0]),
      }),
    clearChecked: (listId: string, itemIds: string[]) =>
      clearChecked.mutateAsync({ listId, itemIds }),
    addComment: (item: ListItem, memberId: string | null, text: string) => {
      const body = newListCommentSchema.parse({ id: newUuidv7(), text });
      return addComment.mutateAsync({
        listId: item.listId,
        itemId: item.id,
        memberId,
        body,
        label: body.text,
      });
    },
    deleteComment: (item: ListItem, comment: ListComment) =>
      deleteComment.mutateAsync({
        listId: item.listId,
        itemId: item.id,
        commentId: comment.id,
        label: comment.text,
      }),
    createList: async (input: Omit<NewList, "id">): Promise<string> => {
      const id = newUuidv7();
      const body = newListSchema.parse({ ...input, id });
      await createList.mutateAsync({ body, label: body.name });
      return id;
    },
    updateList: (list: { id: string; name: string }, patch: ListUpdate) =>
      updateList.mutateAsync({
        listId: list.id,
        body: listUpdateSchema.parse(patch),
        label: patch.name ?? list.name,
      }),
  };
}

/**
 * Moves an item to another aisle (`PATCH` with a category), which recategorizes its product, so every item of it
 * moves. Online only: it needs an adult, and a wrong aisle set offline would file every item of that product wrongly.
 *
 * @returns The mutation, taking the item and its new aisle.
 */
export function useSetItemAisle() {
  return useApiMutation(
    (input: { item: ListItem; category: ListItem["category"] }, headers) =>
      apiFetch(listItemSchema, `/lists/${input.item.listId}/items/${input.item.id}`, {
        method: "PATCH",
        body: { category: input.category },
        headers,
      }),
    ["list", "list_item", "product"],
  );
}

/**
 * Deletes a list. Online only: deleting a whole list needs an adult, and the screen confirms it first.
 *
 * @returns The mutation, taking the list's id.
 */
export function useDeleteList() {
  return useApiMutation(
    (input: { id: string }, headers) =>
      apiFetch(z.undefined(), `/lists/${input.id}`, { method: "DELETE", headers }),
    ["list"],
  );
}
