// route.ts: GET and POST /api/v1/chores: the household's chores, and adding one.

import { createChore, getDb, listChores } from "@app/core";
import { newChoreSchema, type Chore, type NewChore } from "@app/shared";
import { defineRoute, json } from "@/server/route";

export const dynamic = "force-dynamic";

/** The live chores, oldest first. Every member and every display may read them (401 without credentials). */
export const GET = defineRoute({
  method: "GET",
  auth: "required",
  handler: ({ principal }): Promise<Chore[]> => listChores(getDb(), principal),
});

/**
 * Adds a chore and answers 201. For adults and admins, or a display with an adult's PIN (403 `forbidden` for a child
 * and the contributor, `pin_required` on a display); 409 `exists` for an id already used; 422 `invalid_schedule` or
 * `unknown_member`; 400 for a bad body.
 */
export const POST = defineRoute<NewChore>({
  method: "POST",
  auth: "required",
  body: newChoreSchema,
  handler: async ({ principal, body }) => json(await createChore(getDb(), principal, body), 201),
});
