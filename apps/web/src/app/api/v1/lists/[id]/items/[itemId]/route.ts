// route.ts: PATCH and DELETE /api/v1/lists/:id/items/:itemId: an item's text, quantity, unit, people, aisle, and
// whether it is checked; and its removal, which an undo can reverse.

import { deleteListItem, getDb, updateListItem } from "@app/core";
import {
  listItemParamsSchema,
  listItemUpdateSchema,
  type ListItem,
  type ListItemUpdate,
} from "@app/shared";
import { defineRoute, noContent } from "@/server/route";

export const dynamic = "force-dynamic";

interface Params {
  id: string;
  itemId: string;
}

/**
 * Changes an item; `checked` is the state wanted. For anyone who may add list items (403, or `pin_required` on a
 * display); changing the aisle also needs an adult (403 `forbidden` for a child, `pin_required` on a display), and on
 * a grocery list recategorizes its product (LST-10); 404 for an item that is missing, deleted, or on another list;
 * 422 `unknown_member` for a new person who isn't an active member, or `one_assignee` for several people on an item
 * that isn't a to-do (LST-8); 400 for a bad body.
 */
export const PATCH = defineRoute<ListItemUpdate, undefined, Params>({
  method: "PATCH",
  auth: "required",
  params: listItemParamsSchema,
  body: listItemUpdateSchema,
  handler: ({ principal, params, body }): Promise<ListItem> =>
    updateListItem(getDb(), principal, params.id, params.itemId, body),
});

/**
 * Deletes an item, softly, and answers 204, also for an item already deleted. For anyone who may add list items (403,
 * or `pin_required` on a display); 404 for a deleted list or an item never on it.
 */
export const DELETE = defineRoute<undefined, undefined, Params>({
  method: "DELETE",
  auth: "required",
  params: listItemParamsSchema,
  handler: async ({ principal, params }) => {
    await deleteListItem(getDb(), principal, params.id, params.itemId);
    return noContent();
  },
});
