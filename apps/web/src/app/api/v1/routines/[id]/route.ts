// route.ts: PATCH and DELETE /api/v1/routines/:id: changing a routine, pausing or resuming it, and deleting it.

import { deleteRoutine, getDb, updateRoutine } from "@app/core";
import { routineUpdateSchema, type Routine, type RoutineUpdate } from "@app/shared";
import * as z from "zod";
import { defineRoute } from "@/server/route";

export const dynamic = "force-dynamic";

interface Params {
  id: string;
}

/** Path parameters: the routine. */
const paramsSchema = z.object({ id: z.uuid() });

/**
 * Changes a routine; steps sent are the whole list. For adults and admins, or a display with an adult's PIN; 404 for
 * an unknown or deleted routine; 422 `unknown_member` or `invalid_window`; 400 for a bad body.
 */
export const PATCH = defineRoute<RoutineUpdate, undefined, Params>({
  method: "PATCH",
  auth: "required",
  params: paramsSchema,
  body: routineUpdateSchema,
  handler: ({ principal, params, body }): Promise<Routine> =>
    updateRoutine(getDb(), principal, params.id, body),
});

/**
 * Deletes a routine and answers 204. For whoever may delete records (403 for a child, the contributor, and a display
 * without a PIN); 404 for an unknown or deleted routine.
 */
export const DELETE = defineRoute<undefined, undefined, Params>({
  method: "DELETE",
  auth: "required",
  params: paramsSchema,
  handler: async ({ principal, params }) => {
    await deleteRoutine(getDb(), principal, params.id);
    return new Response(null, { status: 204 });
  },
});
