// route.ts: POST /api/v1/lists/:id/items: adding an item at the top of a list.

import { createListItem, getDb } from "@app/core";
import { listParamsSchema, newListItemSchema, type NewListItem } from "@app/shared";
import { defineRoute, json } from "@/server/route";

export const dynamic = "force-dynamic";

interface Params {
  id: string;
}

/**
 * Adds an item: 201 with the item, or 200 when its id is already that item on this list (a replay). For anyone who
 * may add list items: 403 for the contributor, `pin_required` on a display whose `editLists` is off; 404 for an
 * unknown or deleted list; 409 `exists` for an id used elsewhere; 422 `unknown_member`, `one_assignee` for several
 * people on an item that isn't a to-do (LST-8), or `not_a_todo` for a due day off a to-do list or a note on a generic
 * one; 400 for a bad body. A grocery item names its product (LST-10), and one sent without a `storeId` is for its
 * product's store (LST-9).
 */
export const POST = defineRoute<NewListItem, undefined, Params>({
  method: "POST",
  auth: "required",
  params: listParamsSchema,
  body: newListItemSchema,
  handler: async ({ principal, params, body }) => {
    const { item, created } = await createListItem(getDb(), principal, params.id, body);
    return json(item, created ? 201 : 200);
  },
});
