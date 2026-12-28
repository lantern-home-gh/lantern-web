// chores.ts: the household's chores: listing them, and an adult's adding, changing, pausing, and deleting one. Their
// occurrences aren't stored; the engine (schedule.ts) works them out when a day is read.

import {
  nowInstant,
  type Chore,
  type ChoreUpdate,
  type NewChore,
  type Temporal,
} from "@app/shared";
import { recordAudit } from "../audit";
import { publishChange } from "../changes/notify";
import type { Db, Tx } from "../db";
import { fromInstant, fromPlainDate, toPlainDate } from "../db/dates";
import { ConflictError, NotFoundError, ValidationFailedError } from "../errors";
import { getHouseholdIntl } from "../household/household";
import { authorize } from "../permissions";
import type { Principal } from "../principal";
import { householdDate, parseChoreRule } from "./schedule";

/** What every chore read takes with it: the assignees, in rotation order. */
const WITH_ASSIGNEES = { assignees: { orderBy: { position: "asc" } } } as const;

/** A chore row with its assignees, as the mapper reads it. */
interface ChoreRow {
  readonly id: string;
  readonly title: string;
  readonly emoji: string | null;
  readonly scheduleRrule: string | null;
  readonly startsOn: Date;
  readonly dueTimes: string[];
  readonly points: number;
  readonly requiresApproval: boolean;
  readonly showOnDisplay: boolean;
  readonly rotation: "none" | "round_robin";
  readonly missedPolicy: "rollover" | "expire";
  readonly active: boolean;
  readonly assignees: readonly { readonly memberId: string }[];
}

/**
 * A chore row on the wire.
 *
 * @param row - The row with its assignees.
 * @returns The chore.
 */
function toChore(row: ChoreRow): Chore {
  return {
    id: row.id,
    title: row.title,
    emoji: row.emoji,
    rrule: row.scheduleRrule,
    startsOn: toPlainDate(row.startsOn),
    dueTimes: row.dueTimes,
    points: row.points,
    requiresApproval: row.requiresApproval,
    showOnDisplay: row.showOnDisplay,
    rotation: row.rotation,
    assigneeIds: row.assignees.map((assignee) => assignee.memberId),
    missedPolicy: row.missedPolicy,
    active: row.active,
  };
}

/**
 * Checks a schedule's rule with the engine, so a chore never stores one it can't read.
 *
 * @param rrule - The rule, or null for a chore done once.
 * @throws ValidationFailedError (`invalid_schedule`) for a rule outside the subset.
 */
function checkRule(rrule: string | null): void {
  if (rrule !== null) parseChoreRule(rrule);
}

/**
 * Checks every assignee is an active member who does chores: not the contributor, who completes none (MEM-1).
 *
 * @param tx - The transaction.
 * @param ids - The assignees.
 * @throws ValidationFailedError (`unknown_member`) for anyone else.
 */
async function checkAssignees(tx: Tx, ids: readonly string[]): Promise<void> {
  if (ids.length === 0) return;
  const found = await tx.member.count({
    where: { id: { in: [...ids] }, active: true, role: { not: "contributor" } },
  });
  if (found !== ids.length) {
    throw new ValidationFailedError("Assign chores to members who do chores.", "unknown_member");
  }
}

/**
 * Due times in order, as the engine reads them.
 *
 * @param times - "HH:MM" times, each once.
 * @returns The same, sorted.
 */
const sortedTimes = (times: readonly string[]) => [...times].sort();

/**
 * The household's chores, oldest first, paused ones too.
 *
 * @param db - The database client.
 * @param principal - Anyone in the household (`records.read`: not the contributor).
 * @returns The live chores; for a display, only those shown on displays.
 * @throws ForbiddenError for a login without a member.
 */
export async function listChores(db: Db, principal: Principal): Promise<Chore[]> {
  authorize(principal, "records.read");
  // A display reads only chores shown on displays, as the day does: All chores showed the ones kept off the wall, such
  // as medication (#1353).
  const onDisplay = principal.kind === "device" || principal.kind === "device-elevated";
  const rows = await db.chore.findMany({
    where: { deletedAt: null, ...(onDisplay ? { showOnDisplay: true } : {}) },
    include: WITH_ASSIGNEES,
    orderBy: { createdAt: "asc" },
  });
  return rows.map(toChore);
}

/**
 * Adds a chore (CHR-1). Its turns count from its first day.
 *
 * @param db - The database client.
 * @param principal - An adult or admin, or a display with an adult's PIN (`activities.write`).
 * @param input - The chore.
 * @returns The chore as saved.
 * @throws ForbiddenError; ConflictError (`exists`) for an id already used; ValidationFailedError for a schedule outside
 *   the subset (`invalid_schedule`) or an assignee who isn't an active member (`unknown_member`).
 *
 * Side effects: writes `chore`, `chore_assignee`, and `audit_log`; publishes a `chore` notice.
 */
export async function createChore(db: Db, principal: Principal, input: NewChore): Promise<Chore> {
  authorize(principal, "activities.write");
  checkRule(input.rrule);
  return db.$transaction(async (tx) => {
    if (
      input.id !== undefined &&
      (await tx.chore.findUnique({ where: { id: input.id } })) !== null
    ) {
      throw new ConflictError("A chore with this id already exists.", "exists");
    }
    await checkAssignees(tx, input.assigneeIds);
    const chore = await tx.chore.create({
      data: {
        ...(input.id === undefined ? {} : { id: input.id }),
        title: input.title,
        emoji: input.emoji,
        scheduleRrule: input.rrule,
        startsOn: fromPlainDate(input.startsOn),
        dueTimes: sortedTimes(input.dueTimes),
        points: input.points,
        requiresApproval: input.requiresApproval,
        showOnDisplay: input.showOnDisplay,
        rotation: input.rotation,
        rotationStartedOn: fromPlainDate(input.startsOn),
        missedPolicy: input.missedPolicy,
        assignees: {
          create: input.assigneeIds.map((memberId, position) => ({ memberId, position })),
        },
      },
      include: WITH_ASSIGNEES,
    });
    await recordAudit(tx, {
      principal,
      action: "chore.create",
      entity: "chore",
      entityId: chore.id,
      diff: { title: chore.title },
    });
    await publishChange(tx, ["chore"], [chore.id]);
    return toChore(chore);
  });
}

/**
 * Changes a chore, pauses it, or resumes it. New assignees, or a change of rotation, restart the turns from the
 * household's today (CHR-1): the count before the change would hand the next turn to whoever its old order said.
 *
 * @param db - The database client.
 * @param principal - An adult or admin, or a display with an adult's PIN (`activities.write`).
 * @param id - The chore.
 * @param patch - What changes.
 * @returns The chore afterwards.
 * @throws ForbiddenError; NotFoundError for an unknown or deleted chore; ValidationFailedError as for a new chore.
 *
 * Side effects: writes `chore`, `chore_assignee`, and `audit_log`; publishes a `chore` notice.
 */
export async function updateChore(
  db: Db,
  principal: Principal,
  id: string,
  patch: ChoreUpdate,
): Promise<Chore> {
  authorize(principal, "activities.write");
  if (patch.rrule !== undefined) checkRule(patch.rrule);
  const { timeZone } = await getHouseholdIntl(db);
  return db.$transaction(async (tx) => {
    const row = await tx.chore.findUnique({ where: { id }, include: WITH_ASSIGNEES });
    if (row?.deletedAt !== null) throw new NotFoundError("There is no such chore.");
    const before = row.assignees.map((assignee) => assignee.memberId);
    const reassigned =
      patch.assigneeIds !== undefined &&
      (patch.assigneeIds.length !== before.length ||
        patch.assigneeIds.some((memberId, index) => memberId !== before[index]));
    if (patch.assigneeIds !== undefined) await checkAssignees(tx, patch.assigneeIds);
    const restart = reassigned || (patch.rotation !== undefined && patch.rotation !== row.rotation);
    if (reassigned) {
      await tx.choreAssignee.deleteMany({ where: { choreId: id } });
      await tx.choreAssignee.createMany({
        data: (patch.assigneeIds ?? []).map((memberId, position) => ({
          choreId: id,
          memberId,
          position,
        })),
      });
    }
    const chore = await tx.chore.update({
      where: { id },
      data: {
        title: patch.title,
        emoji: patch.emoji,
        scheduleRrule: patch.rrule,
        startsOn: patch.startsOn === undefined ? undefined : fromPlainDate(patch.startsOn),
        dueTimes: patch.dueTimes === undefined ? undefined : sortedTimes(patch.dueTimes),
        points: patch.points,
        requiresApproval: patch.requiresApproval,
        showOnDisplay: patch.showOnDisplay,
        rotation: patch.rotation,
        rotationStartedOn: restart
          ? fromPlainDate(householdDate(nowInstant(), timeZone))
          : undefined,
        missedPolicy: patch.missedPolicy,
        active: patch.active,
      },
      include: WITH_ASSIGNEES,
    });
    await recordAudit(tx, {
      principal,
      action: "chore.update",
      entity: "chore",
      entityId: id,
      diff: patch,
    });
    await publishChange(tx, ["chore"], [id]);
    return toChore(chore);
  });
}

/**
 * Deletes a chore, softly, as lists are.
 *
 * @param db - The database client.
 * @param principal - Whoever may delete records (`records.delete`).
 * @param id - The chore.
 * @throws ForbiddenError; NotFoundError for an unknown or already deleted chore.
 *
 * Side effects: writes `chore` and `audit_log`; publishes a `chore` notice.
 */
export async function deleteChore(db: Db, principal: Principal, id: string): Promise<void> {
  authorize(principal, "records.delete");
  await db.$transaction(async (tx) => {
    const row = await tx.chore.findUnique({ where: { id } });
    if (row?.deletedAt !== null) throw new NotFoundError("There is no such chore.");
    await tx.chore.update({ where: { id }, data: { deletedAt: fromInstant(nowInstant()) } });
    await recordAudit(tx, {
      principal,
      action: "chore.delete",
      entity: "chore",
      entityId: id,
      diff: { title: row.title },
    });
    await publishChange(tx, ["chore"], [id]);
  });
}

/**
 * Takes a member off every live chore, for their deactivation. The day's columns are active members only, while the
 * turns rotated over every assignee, so a deactivated member's turns went into no column and couldn't be credited to
 * anyone else: one day in every few vanished unseen (#1348). Each rotating chore they were on restarts its turns from
 * today among those left, as a change of assignees does; a chore left with nobody becomes anyone's. A reactivation
 * puts nobody back.
 *
 * @param tx - The deactivation's transaction.
 * @param memberId - The member.
 * @param today - The household's today.
 * @returns The chores changed.
 *
 * Side effects: rewrites those chores' `chore_assignee` rows and their `rotation_started_on`; publishes a `chore`
 *   notice for them.
 */
export async function leaveChores(
  tx: Tx,
  memberId: string,
  today: Temporal.PlainDate,
): Promise<string[]> {
  const chores = await tx.chore.findMany({
    where: { deletedAt: null, assignees: { some: { memberId } } },
    include: WITH_ASSIGNEES,
    orderBy: { id: "asc" },
  });
  for (const chore of chores) {
    const rest = chore.assignees.filter((assignee) => assignee.memberId !== memberId);
    await tx.choreAssignee.deleteMany({ where: { choreId: chore.id } });
    await tx.choreAssignee.createMany({
      data: rest.map((assignee, position) => ({
        choreId: chore.id,
        memberId: assignee.memberId,
        position,
      })),
    });
    if (chore.rotation !== "none") {
      await tx.chore.update({
        where: { id: chore.id },
        data: { rotationStartedOn: fromPlainDate(today) },
      });
    }
  }
  const ids = chores.map((chore) => chore.id);
  if (ids.length > 0) await publishChange(tx, ["chore"], ids);
  return ids;
}
