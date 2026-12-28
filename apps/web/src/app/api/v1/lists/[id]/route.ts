// route.ts: PATCH and DELETE /api/v1/lists/:id: a list's name, colour, icon, type, and place, and its removal.

import { deleteList, getDb, updateList } from "@app/core";
import { listParamsSchema, listUpdateSchema, type List, type ListUpdate } from "@app/shared";
import { defineRoute, noContent } from "@/server/route";

export const dynamic = "force-dynamic";

interface Params {
  id: string;
}

/**
 * Changes a list. For anyone who may add list items (403, or `pin_required` on a display); 404 for an unknown or
 * deleted list; 422 `default_list` for retyping the default Grocery list; 400 for a bad body.
 */
export const PATCH = defineRoute<ListUpdate, undefined, Params>({
  method: "PATCH",
  auth: "required",
  params: listParamsSchema,
  body: listUpdateSchema,
  handler: ({ principal, params, body }): Promise<List> =>
    updateList(getDb(), principal, params.id, body),
});

/**
 * Deletes a list, softly, and answers 204. For adults and admins, or a display with an adult's PIN (403 for a child,
 * `pin_required` on a display); 404 for an unknown or deleted list; 422 `default_list` for the default Grocery list.
 */
export const DELETE = defineRoute<undefined, undefined, Params>({
  method: "DELETE",
  auth: "required",
  params: listParamsSchema,
  handler: async ({ principal, params }) => {
    await deleteList(getDb(), principal, params.id);
    return noContent();
  },
});
