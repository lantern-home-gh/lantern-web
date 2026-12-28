// route.ts: POST /api/v1/lists/:id/items/restore: undoing a delete or a clear, by the ids it removed.

import { getDb, restoreListItems } from "@app/core";
import { listItemIdsSchema, listParamsSchema, type ListItemIds } from "@app/shared";
import { defineRoute, noContent } from "@/server/route";

export const dynamic = "force-dynamic";

interface Params {
  id: string;
}

/**
 * Brings deleted items back in their places and answers 204; ids already live, unknown, or on another list are
 * ignored. For anyone who may add list items (403, or `pin_required` on a display); 404 for a missing or deleted
 * list; 400 for a bad body (1 to 500 ids).
 */
export const POST = defineRoute<ListItemIds, undefined, Params>({
  method: "POST",
  auth: "required",
  params: listParamsSchema,
  body: listItemIdsSchema,
  handler: async ({ principal, params, body }) => {
    await restoreListItems(getDb(), principal, params.id, body.itemIds);
    return noContent();
  },
});
