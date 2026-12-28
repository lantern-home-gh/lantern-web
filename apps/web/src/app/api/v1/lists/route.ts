// route.ts: GET and POST /api/v1/lists: every list with its items, as the Lists screen and the displays show them, and
// adding a list.

import { createList, getDb, listBoard } from "@app/core";
import { newListSchema, type List, type NewList } from "@app/shared";
import { defineRoute, json } from "@/server/route";

export const dynamic = "force-dynamic";

/** The lists, in order, each with its live items. Every signed-in member and every display may (401 otherwise). */
export const GET = defineRoute({
  method: "GET",
  auth: "required",
  handler: ({ principal }): Promise<List[]> => listBoard(getDb(), principal),
});

/**
 * Adds a list, after the others: 201 with the list, or 200 when its id was already used for it (a replay). For anyone
 * who may add list items: 403 for the contributor, `pin_required` on a display whose `editLists` is off; 409 `exists`
 * for an id of a deleted list; 400 for a bad body. Side effects: as createList.
 */
export const POST = defineRoute<NewList>({
  method: "POST",
  auth: "required",
  body: newListSchema,
  handler: async ({ principal, body }) => {
    const { list, created } = await createList(getDb(), principal, body);
    return json(list, created ? 201 : 200);
  },
});
