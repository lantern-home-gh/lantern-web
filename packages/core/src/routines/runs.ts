// runs.ts: a day's run of a routine: its steps marked done or not, as states, and the run complete, with its points,
// once every step is.

import { Temporal, nowInstant, type RoutineRun } from "@app/shared";
import * as z from "zod";
import { publishChange } from "../changes/notify";
import type { Db } from "../db";
import { fromInstant, fromPlainDate, toInstant, toPlainDate } from "../db/dates";
import { NotFoundError, ValidationFailedError } from "../errors";
import { getHouseholdIntl, getHouseholdSettings } from "../household/household";
import { authorize } from "../permissions";
import { matchCredits } from "../points/match";
import type { Principal } from "../principal";
import { householdDate } from "../chores/schedule";
import { ruleDays } from "./routines";

/** The ledger's reference for a run's points: the routine and the day. */
const REF_TYPE = "routine_run";

/** A stored run's steps, read leniently: anything but a list of ids reads as none done. */
const stepIdsSchema = z.array(z.string()).catch([]);

/**
 * The steps of a run that are still the routine's, in the routine's order: a step deleted since is left out.
 *
 * @param stored - The run's `completed_step_ids`.
 * @param steps - The routine's steps, in order.
 * @returns The ids.
 */
export function doneSteps(stored: unknown, steps: readonly { readonly id: string }[]): string[] {
  const done = new Set(stepIdsSchema.parse(stored));
  return steps.filter((step) => done.has(step.id)).map((step) => step.id);
}

/**
 * Marks one of a routine's steps done or not on a day (CHR-5): a state, so a replay changes nothing. Once every step is
 * done the run is complete and its points are appended (RWD-1), unless points are off (RWD-8); a step undone after
 * that takes the completion back, and what the run credited, as a reversal.
 *
 * @param db - The database client.
 * @param principal - The routine's member, an adult or admin, or a display (`activities.complete`).
 * @param routineId - The routine.
 * @param dateText - The day, `2031-03-12`.
 * @param stepId - The step.
 * @param done - Whether it's done.
 * @returns The day's run.
 * @throws ForbiddenError (a child marking another's); NotFoundError for an unknown, paused, or deleted routine, a day
 *   that isn't one of its days, or a step that isn't one of its own; ValidationFailedError (`not_yet`) for a day after
 *   today.
 *
 * Side effects: writes `routine_run` and, with points, `point_entry`, under the routine's row lock, so two taps on a
 * display and a phone never both complete it; publishes `routine` and `points` notices.
 */
export async function markStep(
  db: Db,
  principal: Principal,
  routineId: string,
  dateText: string,
  stepId: string,
  done: boolean,
): Promise<RoutineRun> {
  let date: Temporal.PlainDate;
  try {
    date = Temporal.PlainDate.from(dateText);
  } catch {
    throw new NotFoundError("There is no such day.");
  }
  const { timeZone } = await getHouseholdIntl(db);
  const { points } = await getHouseholdSettings(db);
  const now = nowInstant();
  return db.$transaction(async (tx) => {
    const locked = await tx.$queryRaw<{ id: string }[]>`
      SELECT "id" FROM "routine" WHERE "id" = ${routineId}::uuid FOR UPDATE`;
    const routine =
      locked.length === 0
        ? null
        : await tx.routine.findUnique({
            where: { id: routineId },
            include: { steps: { orderBy: { sortOrder: "asc" } } },
          });
    if (routine?.deletedAt !== null || !routine.active) {
      throw new NotFoundError("There is no such routine to do.");
    }
    authorize(principal, "activities.complete", { memberId: routine.memberId });
    if (!ruleDays(routine.daysRrule).includes(date.dayOfWeek)) {
      throw new NotFoundError("The routine isn't on that day.");
    }
    if (Temporal.PlainDate.compare(date, householdDate(now, timeZone)) > 0) {
      throw new ValidationFailedError("A routine is done on its day, not before.", "not_yet");
    }
    if (!routine.steps.some((step) => step.id === stepId)) {
      throw new NotFoundError("The routine has no such step.");
    }
    const run = await tx.routineRun.upsert({
      where: { routineId_date: { routineId, date: fromPlainDate(date) } },
      create: { routineId, date: fromPlainDate(date) },
      update: {},
    });
    const marked = new Set(doneSteps(run.completedStepIds, routine.steps));
    if (done) marked.add(stepId);
    else marked.delete(stepId);
    const ids = routine.steps.filter((step) => marked.has(step.id)).map((step) => step.id);
    const complete = ids.length === routine.steps.length;
    const refId = `${routineId}/${date.toString()}`;
    let { completedAt } = run;
    // Matched by member: summing only the routine's member now, an undo after it passed to someone else took nothing back
    // from the member before, and finishing again paid both (#1371).
    if (complete && completedAt === null) {
      completedAt = fromInstant(now);
      if (points) {
        await matchCredits(tx, principal, {
          refType: REF_TYPE,
          refId,
          memberId: routine.memberId,
          target: routine.pointsOnComplete,
          reason: "routine",
        });
      }
    } else if (!complete && completedAt !== null) {
      completedAt = null;
      // Everything the run credited, whoever holds it, rather than its points now, which an adult may have changed.
      await matchCredits(tx, principal, {
        refType: REF_TYPE,
        refId,
        memberId: null,
        target: 0,
        reason: "routine",
      });
    }
    const saved = await tx.routineRun.update({
      where: { id: run.id },
      data: { completedStepIds: ids, completedAt },
    });
    await publishChange(tx, ["routine"], [routineId]);
    return {
      routineId,
      date: toPlainDate(saved.date),
      completedStepIds: ids,
      completedAt: saved.completedAt === null ? null : toInstant(saved.completedAt),
    };
  });
}
