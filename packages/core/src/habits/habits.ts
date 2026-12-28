// habits.ts: the household's habits: listing them with where each stands, and an adult's adding, changing, pausing,
// and deleting one. Logging a day's count is logs.ts.

import {
  habitProgress,
  habitStreak,
  nowInstant,
  recentSince,
  type Habit,
  type HabitRule,
  type NewHabit,
  type HabitUpdate,
  Temporal,
} from "@app/shared";
import { recordAudit } from "../audit";
import { publishChange } from "../changes/notify";
import { householdDate } from "../chores/schedule";
import type { Db, Tx } from "../db";
import { fromInstant, toPlainDate } from "../db/dates";
import { ConflictError, NotFoundError, ValidationFailedError } from "../errors";
import { authorize } from "../permissions";
import type { Principal } from "../principal";

/** What every habit read takes with it: its logs, oldest first. */
export const WITH_LOGS = { logs: { orderBy: { date: "asc" } } } as const;

/** A habit row with its logs, as the mapper reads it. */
export interface HabitRow {
  readonly id: string;
  readonly memberId: string;
  readonly title: string;
  readonly emoji: string | null;
  readonly targetCount: number;
  readonly period: Habit["period"];
  readonly pointsPerLog: number;
  readonly active: boolean;
  readonly logs: readonly { readonly date: Date; readonly count: number }[];
}

/** The household's clock and calendar, which a habit's periods follow. */
export interface HabitClock {
  readonly today: Temporal.PlainDate;
  readonly weekStart: number;
}

/**
 * The household's today and week start.
 *
 * @param db - The database client or a transaction.
 * @returns Them; today in UTC and weeks from Sunday before setup.
 */
export async function habitClock(db: Db | Tx): Promise<HabitClock> {
  const household = await db.household.findFirst({
    where: { singleton: true },
    select: { timezone: true, weekStart: true },
  });
  return {
    today: householdDate(nowInstant(), household?.timezone ?? "UTC"),
    weekStart: household?.weekStart ?? 0,
  };
}

/**
 * A habit row on the wire, with where it stands today.
 *
 * @param row - The habit, read with {@link WITH_LOGS}.
 * @param clock - The household's today and week start.
 * @returns The habit.
 */
export function toHabit(row: HabitRow, clock: HabitClock): Habit {
  const rule: HabitRule = {
    period: row.period,
    target: row.targetCount,
    weekStart: clock.weekStart,
  };
  const logs = row.logs.map((log) => ({ date: toPlainDate(log.date), count: log.count }));
  const since = recentSince(clock.today, rule);
  return {
    id: row.id,
    memberId: row.memberId,
    title: row.title,
    emoji: row.emoji,
    target: row.targetCount,
    period: row.period,
    points: row.pointsPerLog,
    active: row.active,
    todayCount: logs.find((log) => log.date.equals(clock.today))?.count ?? 0,
    progress: habitProgress(logs, rule, clock.today),
    streak: habitStreak(logs, rule, clock.today),
    recent: logs.filter((log) => Temporal.PlainDate.compare(log.date, since) >= 0),
  };
}

/**
 * Checks a habit's member does chores: an active member, not the contributor, who logs none (MEM-1).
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
    throw new ValidationFailedError("A habit is for a member who does chores.", "unknown_member");
  }
}

/**
 * The household's habits, oldest first, paused ones too, each with its progress and streak today.
 *
 * @param db - The database client.
 * @param principal - Anyone in the household, or a display (`records.read`: not the contributor).
 * @returns The live habits.
 * @throws ForbiddenError for the contributor or a login without a member.
 */
export async function listHabits(db: Db, principal: Principal): Promise<Habit[]> {
  authorize(principal, "records.read");
  const clock = await habitClock(db);
  const rows = await db.habit.findMany({
    where: { deletedAt: null },
    include: WITH_LOGS,
    orderBy: { createdAt: "asc" },
  });
  return rows.map((row) => toHabit(row, clock));
}

/**
 * Adds a habit (RWD-6).
 *
 * @param db - The database client.
 * @param principal - An adult or admin, or a display with an adult's PIN (`activities.write`).
 * @param input - The habit.
 * @returns The habit as saved.
 * @throws ForbiddenError; ConflictError (`exists`) for an id already used; ValidationFailedError (`unknown_member`)
 *   for a member who doesn't do chores.
 * Side effects: writes `habit` and `audit_log`; publishes a `habit` notice.
 */
export async function createHabit(db: Db, principal: Principal, input: NewHabit): Promise<Habit> {
  authorize(principal, "activities.write");
  return db.$transaction(async (tx) => {
    if (input.id !== undefined && (await tx.habit.count({ where: { id: input.id } })) > 0) {
      throw new ConflictError("A habit with this id already exists.", "exists");
    }
    await checkMember(tx, input.memberId);
    const row = await tx.habit.create({
      data: {
        ...(input.id === undefined ? {} : { id: input.id }),
        memberId: input.memberId,
        title: input.title,
        emoji: input.emoji,
        targetCount: input.target,
        period: input.period,
        pointsPerLog: input.points,
      },
      include: WITH_LOGS,
    });
    await recordAudit(tx, {
      principal,
      action: "habit.create",
      entity: "habit",
      entityId: row.id,
      diff: { title: row.title },
    });
    await publishChange(tx, ["habit"], [row.id]);
    return toHabit(row, await habitClock(tx));
  });
}

/**
 * Changes a habit, pauses it, or resumes it. Its logs stay, so a changed target re-reads its past periods.
 *
 * @param db - The database client.
 * @param principal - An adult or admin, or a display with an adult's PIN (`activities.write`).
 * @param id - The habit.
 * @param patch - What changes.
 * @returns The habit afterwards.
 * @throws ForbiddenError; NotFoundError for an unknown or deleted habit; ValidationFailedError (`unknown_member`).
 * Side effects: writes `habit` and `audit_log`; publishes a `habit` notice.
 */
export async function updateHabit(
  db: Db,
  principal: Principal,
  id: string,
  patch: HabitUpdate,
): Promise<Habit> {
  authorize(principal, "activities.write");
  return db.$transaction(async (tx) => {
    const row = await tx.habit.findUnique({ where: { id }, select: { deletedAt: true } });
    if (row?.deletedAt !== null) throw new NotFoundError("There is no such habit.");
    if (patch.memberId !== undefined) await checkMember(tx, patch.memberId);
    const updated = await tx.habit.update({
      where: { id },
      data: {
        memberId: patch.memberId,
        title: patch.title,
        emoji: patch.emoji,
        targetCount: patch.target,
        period: patch.period,
        pointsPerLog: patch.points,
        active: patch.active,
      },
      include: WITH_LOGS,
    });
    await recordAudit(tx, {
      principal,
      action: "habit.update",
      entity: "habit",
      entityId: id,
      diff: patch,
    });
    await publishChange(tx, ["habit"], [id]);
    return toHabit(updated, await habitClock(tx));
  });
}

/**
 * Deletes a habit, softly, as routines are; its logs and the points they earned stay.
 *
 * @param db - The database client.
 * @param principal - Whoever may delete records (`records.delete`).
 * @param id - The habit.
 * @throws ForbiddenError; NotFoundError for an unknown or already deleted habit.
 * Side effects: writes `habit` and `audit_log`; publishes a `habit` notice.
 */
export async function deleteHabit(db: Db, principal: Principal, id: string): Promise<void> {
  authorize(principal, "records.delete");
  await db.$transaction(async (tx) => {
    const row = await tx.habit.findUnique({
      where: { id },
      select: { deletedAt: true, title: true },
    });
    if (row?.deletedAt !== null) throw new NotFoundError("There is no such habit.");
    await tx.habit.update({ where: { id }, data: { deletedAt: fromInstant(nowInstant()) } });
    await recordAudit(tx, {
      principal,
      action: "habit.delete",
      entity: "habit",
      entityId: id,
      diff: { title: row.title },
    });
    await publishChange(tx, ["habit"], [id]);
  });
}
