// route.ts: PATCH and DELETE /api/v1/habits/:id: changing a habit, pausing or resuming it, and deleting it.

import { deleteHabit, getDb, updateHabit } from "@app/core";
import { habitParamsSchema, habitUpdateSchema, type Habit, type HabitUpdate } from "@app/shared";
import { defineRoute, noContent } from "@/server/route";

export const dynamic = "force-dynamic";

interface Params {
  id: string;
}

/**
 * Changes a habit. For adults and admins, or a display with an adult's PIN; 404 for an unknown or deleted habit; 422
 * `unknown_member`; 400 for a bad body.
 */
export const PATCH = defineRoute<HabitUpdate, undefined, Params>({
  method: "PATCH",
  auth: "required",
  params: habitParamsSchema,
  body: habitUpdateSchema,
  handler: ({ principal, params, body }): Promise<Habit> =>
    updateHabit(getDb(), principal, params.id, body),
});

/**
 * Deletes a habit and answers 204. For whoever may delete records (403 for a child, the contributor, and a display
 * without a PIN); 404 for an unknown or deleted habit.
 */
export const DELETE = defineRoute<undefined, undefined, Params>({
  method: "DELETE",
  auth: "required",
  params: habitParamsSchema,
  handler: async ({ principal, params }) => {
    await deleteHabit(getDb(), principal, params.id);
    return noContent();
  },
});
