// route.ts: POST /api/v1/lists/:id/clear-checked: clearing the checked items the screen showed.

import { clearCheckedItems, getDb } from "@app/core";
import {
  listItemIdsSchema,
  listParamsSchema,
  type ClearCheckedResponse,
  type ListItemIds,
} from "@app/shared";
import { defineRoute } from "@/server/route";

export const dynamic = "force-dynamic";

interface Params {
  id: string;
}

/**
 * Clears those of the given items still checked, and answers 200 with the ids cleared, for an undo; an item unchecked
 * in the meantime stays. For anyone who may add list items (403, or `pin_required` on a display); 404 for a missing or
 * deleted list; 400 for a bad body (1 to 500 ids).
 */
export const POST = defineRoute<ListItemIds, undefined, Params>({
  method: "POST",
  auth: "required",
  params: listParamsSchema,
  body: listItemIdsSchema,
  handler: ({ principal, params, body }): Promise<ClearCheckedResponse> =>
    clearCheckedItems(getDb(), principal, params.id, body.itemIds),
});
