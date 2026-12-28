// route.ts: POST /api/v1/routines/:id/runs/:date/steps/:stepId: a routine's step marked done or not on a day, the run
// completing, with its points, once every step is.

import { getDb, markStep } from "@app/core";
import {
  routineStepParamsSchema,
  routineStepWriteSchema,
  type RoutineRun,
  type RoutineStepWrite,
} from "@app/shared";
import { defineRoute } from "@/server/route";

export const dynamic = "force-dynamic";

interface Params {
  id: string;
  date: string;
  stepId: string;
}

/**
 * Marks the step and answers with the day's run. For the routine's member, an adult or admin, or a display (403 for a
 * child marking another's); 404 for an unknown, paused, or deleted routine, a day it isn't on, or a step not its own;
 * 422 `not_yet` for a day after today; 400 for a bad body.
 */
export const POST = defineRoute<RoutineStepWrite, undefined, Params>({
  method: "POST",
  auth: "required",
  params: routineStepParamsSchema,
  body: routineStepWriteSchema,
  handler: ({ principal, params, body }): Promise<RoutineRun> =>
    markStep(getDb(), principal, params.id, params.date, params.stepId, body.done),
});
