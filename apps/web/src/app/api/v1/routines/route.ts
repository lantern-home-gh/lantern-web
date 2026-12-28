// route.ts: GET and POST /api/v1/routines: the household's routines, and adding one.

import { createRoutine, getDb, listRoutines } from "@app/core";
import { newRoutineSchema, type NewRoutine, type Routine } from "@app/shared";
import { defineRoute, json } from "@/server/route";

export const dynamic = "force-dynamic";

/** The live routines, oldest first, with their steps. Every member and every display may read them. */
export const GET = defineRoute({
  method: "GET",
  auth: "required",
  handler: ({ principal }): Promise<Routine[]> => listRoutines(getDb(), principal),
});

/**
 * Adds a routine and answers 201. For adults and admins, or a display with an adult's PIN (403 otherwise); 409
 * `exists` for an id already used; 422 `unknown_member`; 400 for a bad body, a window ending before it starts among
 * them.
 */
export const POST = defineRoute<NewRoutine>({
  method: "POST",
  auth: "required",
  body: newRoutineSchema,
  handler: async ({ principal, body }) => json(await createRoutine(getDb(), principal, body), 201),
});
