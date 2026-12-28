// route.ts: GET and POST /api/v1/stores: the household's stores with their layouts, and adding one.

import { createStore, getDb, listStores } from "@app/core";
import { newStoreSchema, type NewStore, type Store } from "@app/shared";
import { defineRoute, json } from "@/server/route";

export const dynamic = "force-dynamic";

/** The live stores, in the household's order. Every signed-in member and every display may (401 otherwise). */
export const GET = defineRoute({
  method: "GET",
  auth: "required",
  handler: ({ principal }): Promise<Store[]> => listStores(getDb(), principal),
});

/**
 * Adds a store after the others and answers 201. For adults and admins, or a display with an adult's PIN (403
 * `forbidden` for a child and the contributor, `pin_required` on a display); 409 `exists` for an id already used; 400
 * for a bad body.
 */
export const POST = defineRoute<NewStore>({
  method: "POST",
  auth: "required",
  body: newStoreSchema,
  handler: async ({ principal, body }) => json(await createStore(getDb(), principal, body), 201),
});
