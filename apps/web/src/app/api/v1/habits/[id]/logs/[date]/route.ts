// route.ts: PUT /api/v1/habits/:id/logs/:date: a habit's count for a day, with the points it earns.

import { getDb, logHabit } from "@app/core";
import {
  habitLogBodySchema,
  habitLogParamsSchema,
  type Habit,
  type HabitLogBody,
} from "@app/shared";
import { defineRoute } from "@/server/route";

export const dynamic = "force-dynamic";

interface Params {
  id: string;
  date: string;
}

/**
 * Sets the day's count and answers with the habit, its progress and streak now. For the habit's member, an adult or
 * admin, or a display (403 for a child logging someone else's, and the contributor); 404 for an unknown or deleted
 * habit or a day that isn't one; 409 `paused`; 422 `future_date` or `too_old`; 400 for a bad count. Side effects: as
 * logHabit.
 */
export const PUT = defineRoute<HabitLogBody, undefined, Params>({
  method: "PUT",
  auth: "required",
  params: habitLogParamsSchema,
  body: habitLogBodySchema,
  handler: ({ principal, params, body }): Promise<Habit> =>
    logHabit(getDb(), principal, params.id, params.date, body.count),
});
