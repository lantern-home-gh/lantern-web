// route.ts: DELETE /api/v1/lists/:id/items/:itemId/comments/:commentId: taking a comment off an item's thread.

import { deleteListComment, getDb } from "@app/core";
import { listCommentParamsSchema } from "@app/shared";
import { defineRoute, noContent } from "@/server/route";

export const dynamic = "force-dynamic";

interface Params {
  id: string;
  itemId: string;
  commentId: string;
}

/**
 * Deletes a comment, softly, and answers 204, also for one already deleted. For whoever wrote it, and an adult or
 * admin for anyone's: 403 for a child's delete of someone else's, `pin_required` on a display; 404 for a list or item
 * that is missing or deleted, or a comment never on it.
 */
export const DELETE = defineRoute<undefined, undefined, Params>({
  method: "DELETE",
  auth: "required",
  params: listCommentParamsSchema,
  handler: async ({ principal, params }) => {
    await deleteListComment(getDb(), principal, params.id, params.itemId, params.commentId);
    return noContent();
  },
});
