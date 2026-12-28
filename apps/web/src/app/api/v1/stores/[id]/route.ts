// route.ts: PATCH and DELETE /api/v1/stores/:id: a store's name and layout, and deleting it.

import { deleteStore, getDb, updateStore } from "@app/core";
import { storeParamsSchema, storeUpdateSchema, type Store, type StoreUpdate } from "@app/shared";
import { defineRoute } from "@/server/route";

export const dynamic = "force-dynamic";

interface Params {
  id: string;
}

/**
 * Renames a store or lays it out again. For adults and admins, or a display with an adult's PIN (403, or
 * `pin_required` on a display); 404 for an unknown or deleted store; 400 for a bad body.
 */
export const PATCH = defineRoute<StoreUpdate, undefined, Params>({
  method: "PATCH",
  auth: "required",
  params: storeParamsSchema,
  body: storeUpdateSchema,
  handler: ({ principal, params, body }): Promise<Store> =>
    updateStore(getDb(), principal, params.id, body),
});

/**
 * Deletes a store, its items and products then being for any store, and answers 204. For whoever may delete records
 * (403 for a child, the contributor, and a display without a PIN); 404 for an unknown or deleted store; 409 `retry`
 * after repeated deadlocks with other edits.
 */
export const DELETE = defineRoute<undefined, undefined, Params>({
  method: "DELETE",
  auth: "required",
  params: storeParamsSchema,
  handler: async ({ principal, params }) => {
    await deleteStore(getDb(), principal, params.id);
    return new Response(null, { status: 204 });
  },
});
