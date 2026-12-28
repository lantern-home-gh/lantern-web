// route.ts: POST /api/v1/lists/:id/items/:itemId/move: moving an item after another, or before one.

import { getDb, moveListItem } from "@app/core";
import {
  listItemMoveSchema,
  listItemParamsSchema,
  type ListItem,
  type ListItemMove,
} from "@app/shared";
import { defineRoute } from "@/server/route";

export const dynamic = "force-dynamic";

interface Params {
  id: string;
  itemId: string;
}

/**
 * Moves an item and answers 200 with it, moved or, when both neighbours named have gone, left where it was. For
 * anyone who may add list items (403, or `pin_required` on a display); 404 for a missing or deleted list or item; 400
 * for a bad body.
 */
export const POST = defineRoute<ListItemMove, undefined, Params>({
  method: "POST",
  auth: "required",
  params: listItemParamsSchema,
  body: listItemMoveSchema,
  handler: ({ principal, params, body }): Promise<ListItem> =>
    moveListItem(getDb(), principal, params.id, params.itemId, body),
});
