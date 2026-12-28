// logs.ts: a habit's count for a day, written as a state, with the points it earns brought to match under the member's
// lock, so a replayed or a changed log never credits twice.

import { HABIT_LOG_DAYS_BACK, Temporal, type Habit } from "@app/shared";
import { publishChange } from "../changes/notify";
import type { Db } from "../db";
import { fromPlainDate } from "../db/dates";
import { ConflictError, NotFoundError, ValidationFailedError } from "../errors";
import { getHouseholdSettings } from "../household/household";
import { authorize } from "../permissions";
import { creditedFor, matchCredits } from "../points/match";
import type { Principal } from "../principal";
import { WITH_LOGS, habitClock, toHabit } from "./habits";

/**
 * Sets a habit's count for a day (RWD-6), and moves the points its log has earned by the logs added or taken off,
 * each at the habit's points per log now (RWD-1); none left takes back everything the day earned.
 *
 * Why points follow the change rather than the count: a log is a state, so writing it again (a retry, a replayed queue)
 * must change nothing, even after an adult changed the rate, and a count lowered later must give back only what was
 * earned. The ledger's entries for the log's reference (`habit_log`, `<habit>/<date>`) are what it has earned, read
 * under the member's row lock so two writes to one log can't both see the old sum, and they go to the habit's member
 * now, any earlier member's taken back. While points are off, nothing is credited, and logs added then earn nothing
 * later.
 *
 * @param db - The database client.
 * @param principal - The member themselves, an adult or admin, or a display (`activities.complete` for the habit's
 *   member).
 * @param habitId - The habit.
 * @param dateText - The day, as `YYYY-MM-DD` on the household's clock.
 * @param count - The day's count, zero or more.
 * @returns The habit, with its progress and streak now.
 * @throws ForbiddenError; NotFoundError for an unknown or deleted habit, or a day that isn't one; ConflictError
 *   `paused` for a paused habit; ValidationFailedError `future_date` for a day after today, `too_old` for one more than
 *   30 days back.
 * Side effects: locks the member's row; writes `habit_log` and, with points on, `point_entry`; publishes `habit` and,
 *   when points move, `points` notices.
 */
export async function logHabit(
  db: Db,
  principal: Principal,
  habitId: string,
  dateText: string,
  count: number,
): Promise<Habit> {
  let date: Temporal.PlainDate;
  try {
    date = Temporal.PlainDate.from(dateText);
  } catch {
    throw new NotFoundError("There is no such day.");
  }
  const habit = await db.habit.findUnique({ where: { id: habitId } });
  if (habit?.deletedAt !== null) throw new NotFoundError("There is no such habit.");
  authorize(principal, "activities.complete", { memberId: habit.memberId });
  if (!habit.active) throw new ConflictError("This habit is paused.", "paused");
  const clock = await habitClock(db);
  if (Temporal.PlainDate.compare(date, clock.today) > 0) {
    throw new ValidationFailedError("A habit is logged for today or a day before.", "future_date");
  }
  if (Temporal.PlainDate.compare(date, clock.today.subtract({ days: HABIT_LOG_DAYS_BACK })) < 0) {
    throw new ValidationFailedError("That day is too long ago to log.", "too_old");
  }
  const { points } = await getHouseholdSettings(db);
  const refId = `${habitId}/${date.toString()}`;

  return db.$transaction(async (tx) => {
    // The member's lock first, so the sum read below is the one the entry appended after it adds to.
    await tx.$queryRaw`SELECT "id" FROM "member" WHERE "id" = ${habit.memberId}::uuid FOR UPDATE`;
    const where = { habitId_date: { habitId, date: fromPlainDate(date) } };
    const previous = (await tx.habitLog.findUnique({ where, select: { count: true } }))?.count ?? 0;
    await tx.habitLog.upsert({
      where,
      create: { habitId, date: fromPlainDate(date), count },
      update: { count },
    });
    if (points && count !== previous) {
      // Only the logs added or taken off are priced, at today's points per log: pricing the whole count again made a
      // replay after an adult changed the rate append a correction, and re-priced an earlier day's logs (#1371). None
      // left takes back everything the day credited. NOTE: the member's lock above comes first, then any earlier
      // member's as matchCredits appends, so two habits passed between the same two members could deadlock; Postgres
      // ends one, and the client's retry runs it again.
      const credited = await creditedFor(tx, "habit_log", refId);
      const target =
        count === 0 ? 0 : Math.max(0, credited + (count - previous) * habit.pointsPerLog);
      await matchCredits(tx, principal, {
        refType: "habit_log",
        refId,
        memberId: habit.memberId,
        target,
        reason: "habit",
      });
    }
    await publishChange(tx, ["habit"], [habitId]);
    return toHabit(
      await tx.habit.findUniqueOrThrow({ where: { id: habitId }, include: WITH_LOGS }),
      clock,
    );
  });
}
