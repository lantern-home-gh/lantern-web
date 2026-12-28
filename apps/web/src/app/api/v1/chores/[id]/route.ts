// route.ts: PATCH and DELETE /api/v1/chores/:id: changing a chore, pausing or resuming it, and deleting it.

import { deleteChore, getDb, updateChore } from "@app/core";
import { choreParamsSchema, choreUpdateSchema, type Chore, type ChoreUpdate } from "@app/shared";
import { defineRoute } from "@/server/route";

export const dynamic = "force-dynamic";

interface Params {
  id: string;
}

/**
 * Changes a chore. For adults and admins, or a display with an adult's PIN; 404 for an unknown or deleted chore; 422
 * `invalid_schedule` or `unknown_member`; 400 for a bad body.
 */
export const PATCH = defineRoute<ChoreUpdate, undefined, Params>({
  method: "PATCH",
  auth: "required",
  params: choreParamsSchema,
  body: choreUpdateSchema,
  handler: ({ principal, params, body }): Promise<Chore> =>
    updateChore(getDb(), principal, params.id, body),
});

/**
 * Deletes a chore and answers 204. For whoever may delete records (403 for a child, the contributor, and a display
 * without a PIN); 404 for an unknown or deleted chore.
 */
export const DELETE = defineRoute<undefined, undefined, Params>({
  method: "DELETE",
  auth: "required",
  params: choreParamsSchema,
  handler: async ({ principal, params }) => {
    await deleteChore(getDb(), principal, params.id);
    return new Response(null, { status: 204 });
  },
});
