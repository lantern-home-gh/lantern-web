// routines.ts: the household's routines: listing them, and an adult's adding, changing, pausing, and deleting
// one. A day's run of one is runs.ts.

import {
  EVERY_DAY,
  mediaUrl,
  nowInstant,
  type NewRoutine,
  type Routine,
  type RoutineStep,
  type RoutineUpdate,
} from "@app/shared";
import { recordAudit } from "../audit";
import { publishChange } from "../changes/notify";
import type { Db, Tx } from "../db";
import { fromInstant } from "../db/dates";
import { ConflictError, NotFoundError, ValidationFailedError } from "../errors";
import { authorize } from "../permissions";
import { pictureFor } from "../photos/pictures";
import type { Principal } from "../principal";

/** The rule's weekday codes, Monday first, as Temporal numbers weekdays from 1. */
const CODES = ["MO", "TU", "WE", "TH", "FR", "SA", "SU"] as const;

/** What every routine read takes with it: the steps, in order. */
/** A routine's steps as every reader reads them: in order, with each one's picture's thumbnail (PHO-1). */
export const ROUTINE_STEPS = {
  orderBy: { sortOrder: "asc" },
  include: { photo: { select: { thumbKey: true } } },
} as const;

const WITH_STEPS = { steps: ROUTINE_STEPS } as const;

/** A step row as {@link ROUTINE_STEPS} reads it. */
interface StepRow {
  readonly id: string;
  readonly title: string;
  readonly emoji: string | null;
  readonly photoId: string | null;
  readonly photo: { readonly thumbKey: string } | null;
}

/**
 * A step on the wire, with its picture's thumbnail's address.
 *
 * @param step - The step row, read with {@link ROUTINE_STEPS}.
 * @returns The step.
 */
export function toRoutineStep(step: StepRow): RoutineStep {
  return {
    id: step.id,
    title: step.title,
    emoji: step.emoji,
    photoId: step.photoId,
    photoUrl: step.photo === null ? null : mediaUrl(step.photo.thumbKey),
  };
}

/**
 * The steps of a write with their pictures as Lantern's own copies (`pictureFor`), made before the write's transaction,
 * since files can't roll back; a copy the write then doesn't keep is purged after a day.
 *
 * @param db - The database client.
 * @param steps - The steps as written.
 * @returns The steps, each picture a picture's id.
 * @throws ValidationFailedError `unknown_photo` for a picture that isn't a ready library photo or a picture.
 */
async function withPictures(db: Db, steps: NewRoutine["steps"]): Promise<NewRoutine["steps"]> {
  return Promise.all(
    steps.map(async (step) => ({
      ...step,
      photoId: step.photoId === null ? null : await pictureFor(db, step.photoId),
    })),
  );
}

/** A routine row with its steps, as the mapper reads it. */
interface RoutineRow {
  readonly id: string;
  readonly memberId: string;
  readonly name: string;
  readonly windowStart: string;
  readonly windowEnd: string;
  readonly daysRrule: string;
  readonly pointsOnComplete: number;
  readonly active: boolean;
  readonly steps: readonly StepRow[];
}

/**
 * The rule for a routine's days, in the chore engine's subset: every day, or weekly on the days named.
 *
 * @param days - Temporal's weekdays, each once.
 * @returns The rule.
 */
export function daysRule(days: readonly number[]): string {
  const sorted = [...new Set(days)].sort((a, b) => a - b);
  return sorted.length === EVERY_DAY.length
    ? "FREQ=DAILY"
    : `FREQ=WEEKLY;BYDAY=${sorted.map((day) => CODES[day - 1] ?? "").join(",")}`;
}

/**
 * A routine's days, read from its rule.
 *
 * @param rule - FREQ=DAILY, or FREQ=WEEKLY with BYDAY, as {@link daysRule} writes it.
 * @returns Temporal's weekdays, in order.
 */
export function ruleDays(rule: string): number[] {
  const byDay = /BYDAY=([A-Z,]+)/.exec(rule)?.[1];
  if (byDay === undefined) return [...EVERY_DAY];
  return byDay
    .split(",")
    .map((code) => (CODES as readonly string[]).indexOf(code) + 1)
    .filter((day) => day > 0)
    .sort((a, b) => a - b);
}

/**
 * A routine row on the wire.
 *
 * @param row - The row with its steps.
 * @returns The routine.
 */
function toRoutine(row: RoutineRow): Routine {
  return {
    id: row.id,
    memberId: row.memberId,
    name: row.name,
    windowStart: row.windowStart,
    windowEnd: row.windowEnd,
    days: ruleDays(row.daysRrule),
    points: row.pointsOnComplete,
    active: row.active,
    steps: row.steps.map(toRoutineStep),
  };
}

/**
 * Checks a routine's member does chores: an active member, not the contributor, who completes none (MEM-1).
 *
 * @param tx - The transaction.
 * @param memberId - The member.
 * @throws ValidationFailedError (`unknown_member`) for anyone else.
 */
async function checkMember(tx: Tx, memberId: string): Promise<void> {
  const found = await tx.member.count({
    where: { id: memberId, active: true, role: { not: "contributor" } },
  });
  if (found === 0) {
    throw new ValidationFailedError("A routine is for a member who does chores.", "unknown_member");
  }
}

/**
 * Writes a routine's steps as the whole list, in order: a step that keeps its id keeps its row, so the day's runs still
 * know it; the rest are made anew, and the steps left out go.
 *
 * @param tx - The transaction.
 * @param routineId - The routine.
 * @param steps - The steps, in order.
 *
 * Side effects: writes `routine_step`.
 */
async function writeSteps(tx: Tx, routineId: string, steps: NewRoutine["steps"]): Promise<void> {
  const existing = new Set(
    (await tx.routineStep.findMany({ where: { routineId }, select: { id: true } })).map(
      (step) => step.id,
    ),
  );
  const kept = steps.flatMap((step) =>
    step.id !== undefined && existing.has(step.id) ? [step.id] : [],
  );
  await tx.routineStep.deleteMany({ where: { routineId, id: { notIn: kept } } });
  for (const [sortOrder, step] of steps.entries()) {
    if (step.id !== undefined && existing.has(step.id)) {
      await tx.routineStep.update({
        where: { id: step.id },
        data: { title: step.title, emoji: step.emoji, photoId: step.photoId, sortOrder },
      });
    } else {
      await tx.routineStep.create({
        data: { routineId, title: step.title, emoji: step.emoji, photoId: step.photoId, sortOrder },
      });
    }
  }
}

/**
 * The household's routines, oldest first, paused ones too.
 *
 * @param db - The database client.
 * @param principal - Anyone in the household, or a display (`records.read`: not the contributor).
 * @returns The live routines.
 * @throws ForbiddenError for a login without a member.
 */
export async function listRoutines(db: Db, principal: Principal): Promise<Routine[]> {
  authorize(principal, "records.read");
  const rows = await db.routine.findMany({
    where: { deletedAt: null },
    include: WITH_STEPS,
    orderBy: { createdAt: "asc" },
  });
  return rows.map(toRoutine);
}

/**
 * Adds a routine (CHR-5).
 *
 * @param db - The database client.
 * @param principal - An adult or admin, or a display with an adult's PIN (`activities.write`).
 * @param input - The routine and its steps.
 * @returns The routine as saved.
 * @throws ForbiddenError; ConflictError (`exists`) for an id already used; ValidationFailedError (`unknown_member`)
 *   for a member who doesn't do chores.
 *
 * Side effects: writes `routine`, `routine_step`, and `audit_log`; publishes a `routine` notice.
 */
export async function createRoutine(
  db: Db,
  principal: Principal,
  input: NewRoutine,
): Promise<Routine> {
  authorize(principal, "activities.write");
  const steps = await withPictures(db, input.steps);
  return db.$transaction(async (tx) => {
    if (
      input.id !== undefined &&
      (await tx.routine.findUnique({ where: { id: input.id } })) !== null
    ) {
      throw new ConflictError("A routine with this id already exists.", "exists");
    }
    await checkMember(tx, input.memberId);
    const routine = await tx.routine.create({
      data: {
        ...(input.id === undefined ? {} : { id: input.id }),
        memberId: input.memberId,
        name: input.name,
        windowStart: input.windowStart,
        windowEnd: input.windowEnd,
        daysRrule: daysRule(input.days),
        pointsOnComplete: input.points,
      },
    });
    await writeSteps(tx, routine.id, steps);
    await recordAudit(tx, {
      principal,
      action: "routine.create",
      entity: "routine",
      entityId: routine.id,
      diff: { name: routine.name },
    });
    await publishChange(tx, ["routine"], [routine.id]);
    return toRoutine(
      await tx.routine.findUniqueOrThrow({ where: { id: routine.id }, include: WITH_STEPS }),
    );
  });
}

/**
 * Changes a routine, pauses it, or resumes it. Steps sent are the whole list in order (see {@link writeSteps}).
 *
 * @param db - The database client.
 * @param principal - An adult or admin, or a display with an adult's PIN (`activities.write`).
 * @param id - The routine.
 * @param patch - What changes.
 * @returns The routine afterwards.
 * @throws ForbiddenError; NotFoundError for an unknown or deleted routine; ValidationFailedError (`unknown_member`) as
 *   for a new routine, and (`invalid_window`) for a window that ends before it starts.
 *
 * Side effects: writes `routine`, `routine_step`, and `audit_log`; publishes a `routine` notice.
 */
export async function updateRoutine(
  db: Db,
  principal: Principal,
  id: string,
  patch: RoutineUpdate,
): Promise<Routine> {
  authorize(principal, "activities.write");
  const steps = patch.steps === undefined ? undefined : await withPictures(db, patch.steps);
  return db.$transaction(async (tx) => {
    const row = await tx.routine.findUnique({ where: { id } });
    if (row?.deletedAt !== null) throw new NotFoundError("There is no such routine.");
    if (patch.memberId !== undefined) await checkMember(tx, patch.memberId);
    if ((patch.windowStart ?? row.windowStart) >= (patch.windowEnd ?? row.windowEnd)) {
      throw new ValidationFailedError("The window ends after it starts.", "invalid_window");
    }
    await tx.routine.update({
      where: { id },
      data: {
        memberId: patch.memberId,
        name: patch.name,
        windowStart: patch.windowStart,
        windowEnd: patch.windowEnd,
        daysRrule: patch.days === undefined ? undefined : daysRule(patch.days),
        pointsOnComplete: patch.points,
        active: patch.active,
      },
    });
    if (steps !== undefined) await writeSteps(tx, id, steps);
    await recordAudit(tx, {
      principal,
      action: "routine.update",
      entity: "routine",
      entityId: id,
      diff: patch,
    });
    await publishChange(tx, ["routine"], [id]);
    return toRoutine(await tx.routine.findUniqueOrThrow({ where: { id }, include: WITH_STEPS }));
  });
}

/**
 * Deletes a routine, softly, as chores are; its runs stay for the history.
 *
 * @param db - The database client.
 * @param principal - Whoever may delete records (`records.delete`).
 * @param id - The routine.
 * @throws ForbiddenError; NotFoundError for an unknown or already deleted routine.
 *
 * Side effects: writes `routine` and `audit_log`; publishes a `routine` notice.
 */
export async function deleteRoutine(db: Db, principal: Principal, id: string): Promise<void> {
  authorize(principal, "records.delete");
  await db.$transaction(async (tx) => {
    const row = await tx.routine.findUnique({ where: { id } });
    if (row?.deletedAt !== null) throw new NotFoundError("There is no such routine.");
    await tx.routine.update({ where: { id }, data: { deletedAt: fromInstant(nowInstant()) } });
    await recordAudit(tx, {
      principal,
      action: "routine.delete",
      entity: "routine",
      entityId: id,
      diff: { name: row.name },
    });
    await publishChange(tx, ["routine"], [id]);
  });
}
