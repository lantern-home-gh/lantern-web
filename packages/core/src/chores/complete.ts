// complete.ts: completing a chore's occurrence and undoing it, with the points it earns or gives back.

// Both are states, so a replay changes nothing, and both lock the chore's row, so two people can't both do one of
// anyone's.

import {
  Temporal,
  nowInstant,
  type ChoreCompletion,
  type ChoreCompletionResult,
} from "@app/shared";
import { publishChange } from "../changes/notify";
import type { Db, Tx } from "../db";
import { fromInstant, fromPlainDate, toInstant, toPlainDate } from "../db/dates";
import { ConflictError, NotFoundError, ValidationFailedError } from "../errors";
import { getHouseholdIntl, getHouseholdSettings } from "../household/household";
import { authorize } from "../permissions";
import { actingMemberId, type Principal } from "../principal";
import { appendPoints } from "../points/ledger";
import {
  assigneesFor,
  turnUnknown,
  householdDate,
  parseOccurrenceKey,
  scheduledDays,
  type ChoreOccurrence,
  type ChoreSchedule,
} from "./schedule";

/** What a completion's points are filed under in the ledger. */
const REF_TYPE = "chore_occurrence";

/** An occurrence found: its chore, the occurrence, and who it goes to (empty for anyone's). */
interface FoundOccurrence {
  readonly chore: {
    readonly id: string;
    readonly points: number;
    readonly requiresApproval: boolean;
  };
  readonly occurrence: ChoreOccurrence;
  readonly assignees: readonly string[];
  /**
   * A rotating chore's day before its turns last restarted, whose turn isn't kept: any of its assignees may do it, and
   * it has one completion whoever did it, so a second member is refused rather than credited again (#1348).
   */
  readonly turnUnknown: boolean;
}

/**
 * Finds an occurrence and locks its chore's row: the chore must be live and active, the key must be one of its
 * occurrences, and the day must not be after today, since nothing is done ahead of time.
 *
 * @param tx - The transaction.
 * @param choreId - The chore.
 * @param key - The occurrence's key: its date, with its time for a chore that has them.
 * @param today - Today, by the household's clock.
 * @returns The occurrence.
 * @throws NotFoundError for an unknown, deleted, or paused chore, or a key that isn't one of its occurrences;
 *   ValidationFailedError (`not_yet`) for a day after today.
 *
 * Side effects: locks the chore's row `FOR UPDATE` until the transaction ends.
 */
async function findOccurrence(
  tx: Tx,
  choreId: string,
  key: string,
  today: Temporal.PlainDate,
): Promise<FoundOccurrence> {
  const locked = await tx.$queryRaw<{ id: string }[]>`
    SELECT "id" FROM "chore" WHERE "id" = ${choreId}::uuid FOR UPDATE`;
  const chore =
    locked.length === 0
      ? null
      : await tx.chore.findUnique({
          where: { id: choreId },
          include: { assignees: { orderBy: { position: "asc" } } },
        });
  const occurrence = parseOccurrenceKey(key);
  if (chore?.deletedAt !== null || !chore.active || occurrence === null) {
    throw new NotFoundError("There is no such chore to do.");
  }
  const schedule: ChoreSchedule = {
    rrule: chore.scheduleRrule,
    startsOn: toPlainDate(chore.startsOn),
    dueTimes: chore.dueTimes.map((time) => Temporal.PlainTime.from(time)),
  };
  const timed =
    occurrence.time === null ? null : occurrence.time.toString({ smallestUnit: "minute" });
  const onItsDay = scheduledDays(schedule, occurrence.date, occurrence.date).length === 1;
  const atItsTime =
    chore.dueTimes.length === 0 ? timed === null : chore.dueTimes.includes(timed ?? "");
  if (!onItsDay || !atItsTime) throw new NotFoundError("The chore isn't due then.");
  if (Temporal.PlainDate.compare(occurrence.date, today) > 0) {
    throw new ValidationFailedError("A chore is done on its day, not before.", "not_yet");
  }
  const turns = {
    rotation: chore.rotation,
    assigneeIds: chore.assignees.map((assignee) => assignee.memberId),
    rotationStartedOn: toPlainDate(chore.rotationStartedOn),
  };
  if (turnUnknown(turns, occurrence)) {
    return { chore, occurrence, assignees: turns.assigneeIds, turnUnknown: true };
  }
  return {
    chore,
    occurrence,
    assignees: assigneesFor(schedule, turns, occurrence),
    turnUnknown: false,
  };
}

/**
 * Who a completion is credited to: the member named, or the caller's own member, who must be one of the occurrence's
 * assignees when it has any. Anyone's chore needs someone named: a display asks who did it.
 *
 * @param found - The occurrence.
 * @param principal - Who is asking.
 * @param named - The member named in the request, if any.
 * @returns The member.
 * @throws ValidationFailedError (`member_required`) when nobody is named or implied; (`not_assignee`) for a member whose
 *   turn or chore it isn't.
 */
function creditedMember(
  found: FoundOccurrence,
  principal: Principal,
  named: string | undefined,
): string {
  const single = found.assignees.length === 1 ? found.assignees[0] : undefined;
  const member = named ?? single ?? actingMemberId(principal) ?? undefined;
  if (member === undefined) {
    throw new ValidationFailedError("Say who did it.", "member_required");
  }
  if (found.assignees.length > 0 && !found.assignees.includes(member)) {
    throw new ValidationFailedError("It isn't their chore to do.", "not_assignee");
  }
  return member;
}

/**
 * An occurrence's completion, for undoing or approving it: found by its chore and key alone, under the chore's row
 * lock. Going through the occurrence's checks refused a chore paused or rescheduled since, so a completion waiting for
 * approval could be neither approved nor sent back, its points stuck (#1349); those checks guard only doing a chore.
 *
 * @param tx - The transaction.
 * @param choreId - The chore.
 * @param key - The occurrence's key.
 * @param principal - Who is asking: their own member is meant when several did it and nobody is named.
 * @param named - The member named in the request, if any.
 * @returns The row with its chore's points, or null when nothing is done for it.
 * @throws NotFoundError for an unknown or deleted chore or a key that isn't one; ValidationFailedError
 *   (`member_required`) for a chore each assignee does a copy of, when nobody is named or implied.
 */
async function findDone(
  tx: Tx,
  choreId: string,
  key: string,
  principal: Principal,
  named: string | undefined,
) {
  const locked = await tx.$queryRaw<{ points: number; deleted: boolean; ownCopies: boolean }[]>`
    SELECT "points", "deleted_at" IS NOT NULL AS "deleted",
      "rotation"::text = 'none' AND (SELECT count(*) FROM "chore_assignee" a WHERE a."chore_id" = "chore"."id") > 1
        AS "ownCopies"
    FROM "chore" WHERE "id" = ${choreId}::uuid FOR UPDATE`;
  const occurrence = parseOccurrenceKey(key);
  const chore = locked[0];
  if (chore === undefined || chore.deleted || occurrence === null) {
    throw new NotFoundError("There is no such chore to do.");
  }
  const rows = await tx.choreCompletion.findMany({
    where: {
      choreId,
      occurrenceDate: fromPlainDate(occurrence.date),
      occurrenceTime: occurrence.time?.toString({ smallestUnit: "minute" }) ?? null,
    },
  });
  // Where each assignee does their own copy, the completion is the member's own; otherwise the occurrence has one.
  let row = chore.ownCopies ? undefined : rows[0];
  if (chore.ownCopies) {
    const member = named ?? actingMemberId(principal);
    if (member === null) {
      throw new ValidationFailedError("Say whose it is.", "member_required");
    }
    row = rows.find((candidate) => candidate.memberId === member);
  }
  return row === undefined ? null : { ...row, chore: { points: chore.points } };
}

/**
 * A completion row on the wire.
 *
 * @param row - The row.
 * @param row.memberId - Who did it.
 * @param row.status - Its state.
 * @param row.completedAt - When.
 * @returns The completion.
 */
function toCompletion(row: {
  memberId: string;
  status: ChoreCompletion["status"];
  completedAt: Date;
}): ChoreCompletion {
  return { memberId: row.memberId, status: row.status, completedAt: toInstant(row.completedAt) };
}

/**
 * Completes an occurrence (CHR-3): done, credited to the member named (on a display, the column tapped, or for anyone's
 * chore whoever did it), with the chore's points appended to their ledger (RWD-1) unless points are off (RWD-8); or,
 * for a chore that requires
 * approval, waiting for an adult with no points yet (#511). Done already, it changes nothing; anyone's chore done by
 * someone else is a conflict.
 *
 * @param db - The database client.
 * @param principal - A member completing their own, an adult or admin anyone's, or a display (`activities.complete`).
 * @param choreId - The chore.
 * @param key - The occurrence's key.
 * @param named - Who did it; implied for a chore with one assignee, or the caller's own.
 * @returns The occurrence's completion.
 * @throws ForbiddenError (a child completing another's); NotFoundError; ValidationFailedError (`not_yet`,
 *   `member_required`, `not_assignee`, and `unknown_member` for a member who isn't active or is the contributor);
 *   ConflictError (`already_done`) for anyone's chore done by someone else.
 *
 * Side effects: writes `chore_completion` and, for points, `point_entry`; publishes `chore` and `points` notices.
 */
export async function completeOccurrence(
  db: Db,
  principal: Principal,
  choreId: string,
  key: string,
  named?: string,
): Promise<ChoreCompletionResult> {
  const { timeZone } = await getHouseholdIntl(db);
  const { points } = await getHouseholdSettings(db);
  const now = nowInstant();
  return db.$transaction(async (tx) => {
    const found = await findOccurrence(tx, choreId, key, householdDate(now, timeZone));
    const memberId = creditedMember(found, principal, named);
    authorize(principal, "activities.complete", { memberId });
    // Locked before the completion's insert, whose foreign key would take a share lock that appendPoints' lock below
    // then has to upgrade: two completions for one member deadlocked that way (#1349). The read also refuses a member
    // who can't be credited, which anyone's chore never checked: an unknown id answered 500, and a deactivated member
    // or the contributor earned points.
    const [credited] = await tx.$queryRaw<{ active: boolean; role: string }[]>`
      SELECT "active", "role"::text AS "role" FROM "member" WHERE "id" = ${memberId}::uuid FOR UPDATE`;
    if (credited === undefined || !credited.active || credited.role === "contributor") {
      throw new ValidationFailedError("They can't be credited with a chore.", "unknown_member");
    }
    const { occurrence } = found;
    const time = occurrence.time?.toString({ smallestUnit: "minute" }) ?? null;
    const existing = await tx.choreCompletion.findFirst({
      where: {
        choreId,
        occurrenceDate: fromPlainDate(occurrence.date),
        occurrenceTime: time,
        ...(found.assignees.length === 0 || found.turnUnknown ? {} : { memberId }),
      },
    });
    if (existing !== null) {
      if (existing.memberId !== memberId) {
        throw new ConflictError("Someone else has done it.", "already_done");
      }
      return { completion: toCompletion(existing) };
    }
    const status = found.chore.requiresApproval ? "pending_approval" : "done";
    const row = await tx.choreCompletion.create({
      data: {
        choreId,
        occurrenceDate: fromPlainDate(occurrence.date),
        occurrenceTime: time,
        memberId,
        status,
        completedAt: fromInstant(now),
        deviceId:
          principal.kind === "device" || principal.kind === "device-elevated"
            ? principal.deviceId
            : null,
        userId: principal.kind === "user" ? principal.userId : null,
      },
    });
    if (status === "done" && points && found.chore.points > 0) {
      await appendPoints(tx, principal, {
        memberId,
        delta: found.chore.points,
        reason: "chore",
        refType: REF_TYPE,
        refId: `${choreId}/${key}`,
      });
    }
    await publishChange(tx, ["chore"], [choreId]);
    return { completion: toCompletion(row) };
  });
}

/**
 * Skips an occurrence (CHR-3, #2033): an adult says it won't be done, so it's settled with no points. It's kept as a
 * `skipped` completion, the row CHR-2 stores for a skip, so the column counts it settled, a chore that rolls over owes
 * nothing for it (`owedOccurrences`), no reminder goes for it, and history counts it neither due nor missed. A member's
 * chore is skipped in their name; anyone's in the skipper's, and stays with anyone's (`placeAnyoneDone`), since nobody
 * did it. Skipped already, it changes nothing; done, it's a conflict. Undoing it is an undo, as for a completion.
 *
 * @param db - The database client.
 * @param principal - An adult or admin, or a display while one's PIN is in force (`approvals.decide`): a child can't
 *   excuse a chore, theirs or anyone's.
 * @param choreId - The chore.
 * @param key - The occurrence's key.
 * @param named - Whose turn or copy is skipped; implied for a chore with one assignee, or the caller's own.
 * @returns The occurrence's completion: the skip.
 * @throws ForbiddenError; NotFoundError for an unknown, deleted, or paused chore or a key that isn't one of its
 *   occurrences; ValidationFailedError (`not_yet`, `member_required`, `not_assignee`, `unknown_member`); ConflictError
 *   (`already_done`) when it was done.
 *
 * Side effects: writes `chore_completion`, under the chore's row lock; publishes a `chore` notice.
 */
export async function skipOccurrence(
  db: Db,
  principal: Principal,
  choreId: string,
  key: string,
  named?: string,
): Promise<ChoreCompletionResult> {
  authorize(principal, "approvals.decide");
  const { timeZone } = await getHouseholdIntl(db);
  const now = nowInstant();
  return db.$transaction(async (tx) => {
    const found = await findOccurrence(tx, choreId, key, householdDate(now, timeZone));
    const memberId = creditedMember(found, principal, named);
    const member = await tx.member.findUnique({
      where: { id: memberId },
      select: { active: true, role: true },
    });
    if (member === null || !member.active || member.role === "contributor") {
      throw new ValidationFailedError("They don't do chores.", "unknown_member");
    }
    const { occurrence } = found;
    const time = occurrence.time?.toString({ smallestUnit: "minute" }) ?? null;
    const existing = await tx.choreCompletion.findFirst({
      where: {
        choreId,
        occurrenceDate: fromPlainDate(occurrence.date),
        occurrenceTime: time,
        ...(found.assignees.length === 0 || found.turnUnknown ? {} : { memberId }),
      },
    });
    if (existing !== null) {
      if (existing.status !== "skipped") {
        throw new ConflictError("It's been done already.", "already_done");
      }
      return { completion: toCompletion(existing) };
    }
    const row = await tx.choreCompletion.create({
      data: {
        choreId,
        occurrenceDate: fromPlainDate(occurrence.date),
        occurrenceTime: time,
        memberId,
        status: "skipped",
        completedAt: fromInstant(now),
        deviceId:
          principal.kind === "device" || principal.kind === "device-elevated"
            ? principal.deviceId
            : null,
        userId: principal.kind === "user" ? principal.userId : null,
      },
    });
    await publishChange(tx, ["chore"], [choreId]);
    return { completion: toCompletion(row) };
  });
}

/**
 * Undoes an occurrence's completion or skip (CHR-3): the row goes, and what the occurrence credited the member is taken
 * back as a reversal (RWD-1), the sum of its entries rather than the chore's points now, which an adult may have changed
 * since; a skip credited nothing. A balance may go below zero when the points were spent. Not done, it changes nothing.
 *
 * @param db - The database client.
 * @param principal - As for completing (`activities.complete`, for the member whose completion it is).
 * @param choreId - The chore.
 * @param key - The occurrence's key.
 * @param named - Whose completion: needed only where several assignees each have their own.
 * @returns The occurrence's completion now: none.
 * @throws ForbiddenError; NotFoundError for an unknown or deleted chore or a key that isn't one (a chore paused or
 *   rescheduled since can still be undone); ValidationFailedError (`member_required`) when several did it and nobody is
 *   named.
 *
 * Side effects: deletes `chore_completion`, appends a reversal to `point_entry` when points were credited; publishes
 * `chore` and `points` notices.
 */
export async function undoOccurrence(
  db: Db,
  principal: Principal,
  choreId: string,
  key: string,
  named?: string,
): Promise<ChoreCompletionResult> {
  return db.$transaction(async (tx) => {
    const existing = await findDone(tx, choreId, key, principal, named);
    if (existing === null) return { completion: null };
    authorize(principal, "activities.complete", { memberId: existing.memberId });
    await tx.choreCompletion.delete({ where: { id: existing.id } });
    const credited = await tx.pointEntry.aggregate({
      where: { memberId: existing.memberId, refType: REF_TYPE, refId: `${choreId}/${key}` },
      _sum: { delta: true },
    });
    const net = credited._sum.delta ?? 0;
    if (net !== 0) {
      await appendPoints(tx, principal, {
        memberId: existing.memberId,
        delta: -net,
        reason: "reversal",
        refType: REF_TYPE,
        refId: `${choreId}/${key}`,
      });
    }
    await publishChange(tx, ["chore"], [choreId]);
    return { completion: null };
  });
}

/**
 * Approves an occurrence's completion that waits for an adult (CHR-1): it becomes approved, and the chore's points are
 * credited now (RWD-1), as a completion needing no approval earns them when done, unless points are off (RWD-8). Anything but waiting, it changes
 * nothing. Declining is an undo, which takes the waiting completion away with no points to give back.
 *
 * @param db - The database client.
 * @param principal - An adult or admin, or a display while one's PIN is in force (`approvals.decide`).
 * @param choreId - The chore.
 * @param key - The occurrence's key.
 * @param named - Whose completion: needed only where several assignees each have their own.
 * @returns The occurrence's completion.
 * @throws ForbiddenError; NotFoundError for an unknown or deleted chore, a key that isn't one, or nothing done for
 *   it (a chore paused or rescheduled since is still decided); ValidationFailedError (`member_required`) when several
 *   did it and nobody is named.
 *
 * Side effects: updates `chore_completion` and appends to `point_entry`, under the chore's row lock, so an approval and
 * an undo of the same completion never interleave; publishes `chore` and `points` notices.
 */
export async function approveOccurrence(
  db: Db,
  principal: Principal,
  choreId: string,
  key: string,
  named?: string,
): Promise<ChoreCompletionResult> {
  authorize(principal, "approvals.decide");
  const { points } = await getHouseholdSettings(db);
  return db.$transaction(async (tx) => {
    const existing = await findDone(tx, choreId, key, principal, named);
    if (existing === null) throw new NotFoundError("Nothing has been done there to approve.");
    if (existing.status !== "pending_approval") return { completion: toCompletion(existing) };
    const row = await tx.choreCompletion.update({
      where: { id: existing.id },
      data: { status: "approved" },
    });
    if (points && existing.chore.points > 0) {
      await appendPoints(tx, principal, {
        memberId: existing.memberId,
        delta: existing.chore.points,
        reason: "chore",
        refType: REF_TYPE,
        refId: `${choreId}/${key}`,
      });
    }
    await publishChange(tx, ["chore"], [choreId]);
    return { completion: toCompletion(row) };
  });
}
