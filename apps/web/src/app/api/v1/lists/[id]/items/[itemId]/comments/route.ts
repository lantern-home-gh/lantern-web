// route.ts: POST /api/v1/lists/:id/items/:itemId/comments: adding a comment to an item's thread.

import { addListComment, getDb, queueLinkPreviews } from "@app/core";
import { listItemParamsSchema, newListCommentSchema, type NewListComment } from "@app/shared";
import { defineRoute, json } from "@/server/route";

export const dynamic = "force-dynamic";

interface Params {
  id: string;
  itemId: string;
}

/**
 * Adds a comment (LST-13): 201 with it, or 200 when its id is already that comment on this item (a replay). For
 * anyone signed in who may add list items: 403 for a display, even with a PIN, and the contributor; 404 for a list or
 * item that is missing or deleted; 409 `exists` for an id used elsewhere; 400 for a bad body. The comments themselves
 * come with their items on GET /lists. Its links are answered `waiting`; while previews are on, the worker fetches them
 * next, and a `list_item` notice says when each is ready.
 */
export const POST = defineRoute<NewListComment, undefined, Params>({
  method: "POST",
  auth: "required",
  params: listItemParamsSchema,
  body: newListCommentSchema,
  handler: async ({ principal, params, body }) => {
    const { comment, created } = await addListComment(
      getDb(),
      principal,
      params.id,
      params.itemId,
      body,
    );
    if (created && (comment.links ?? []).length > 0) await queueLinkPreviews(getDb());
    return json(comment, created ? 201 : 200);
  },
});
