// recap.ts: a week's recap for each member who does chores: what the week earned and spent, the chores done of those
// due, the routines finished, and where their habits' streaks stand.

// The week is cut by the household's week start and its days are on the household's clock, so a star earned at 23:30
// on Sunday counts in the week it was earned in wherever the server is. The chores come from the chore history
// (history.ts), which already works out what was due.

import { Temporal, nowInstant, startOfWeek, type Recap } from "@app/shared";
import { choreHistory } from "../chores/history";
import { householdDate } from "../chores/schedule";
import type { Db } from "../db";
import { fromInstant, fromPlainDate } from "../db/dates";
import { WITH_LOGS, toHabit } from "../habits/habits";
import { authorize } from "../permissions";
import type { Principal } from "../principal";

/**
 * The recap of the week a day is in (RWD-7).
 *
 * @param db - The database client.
 * @param principal - Anyone in the household, or a display (`records.read`: not the contributor).
 * @param day - Any day in the week wanted; today, on the household's clock, without one.
 * @returns The week's first and last days, and each member's recap, in the household's order.
 * @throws ForbiddenError for the contributor or a login without a member.
 */
export async function weeklyRecap(
  db: Db,
  principal: Principal,
  day?: Temporal.PlainDate,
): Promise<Recap> {
  authorize(principal, "records.read");
  const household = await db.household.findFirst({
    where: { singleton: true },
    select: { timezone: true, weekStart: true },
  });
  const timeZone = household?.timezone ?? "UTC";
  const weekStart = household?.weekStart ?? 0;
  const today = householdDate(nowInstant(), timeZone);
  const start = startOfWeek(day ?? today, weekStart);
  const end = start.add({ days: 6 });
  // The habits' streaks as they stood at the week's end, or now while the week is still going.
  const asOf = Temporal.PlainDate.compare(end, today) < 0 ? end : today;
  const from = start.toZonedDateTime({ timeZone }).toInstant();
  const until = end.add({ days: 1 }).toZonedDateTime({ timeZone }).toInstant();

  const [history, entries, runs, habits] = await Promise.all([
    choreHistory(db, principal, start, end),
    db.pointEntry.groupBy({
      by: ["memberId", "reason"],
      where: { createdAt: { gte: fromInstant(from), lt: fromInstant(until) } },
      _sum: { delta: true },
    }),
    db.routineRun.findMany({
      where: {
        date: { gte: fromPlainDate(start), lte: fromPlainDate(end) },
        completedAt: { not: null },
        routine: { deletedAt: null },
      },
      select: { routine: { select: { memberId: true } } },
    }),
    db.habit.findMany({
      where: { deletedAt: null, active: true },
      include: WITH_LOGS,
      orderBy: { createdAt: "asc" },
    }),
  ]);

  return {
    start,
    end,
    members: history.members.map((member) => {
      const own = entries.filter((entry) => entry.memberId === member.memberId);
      const sum = (spending: boolean) =>
        own
          .filter((entry) => (entry.reason === "redemption") === spending)
          .reduce((total, entry) => total + (entry._sum.delta ?? 0), 0);
      return {
        memberId: member.memberId,
        earned: sum(false),
        spent: -sum(true),
        choresDue: member.due,
        choresDone: member.done,
        anyone: member.anyone,
        routinesFinished: runs.filter((run) => run.routine.memberId === member.memberId).length,
        habits: habits
          .filter((habit) => habit.memberId === member.memberId)
          .map((habit) => {
            const read = toHabit(habit, { today: asOf, weekStart });
            return {
              habitId: read.id,
              title: read.title,
              emoji: read.emoji,
              period: read.period,
              streak: read.streak,
            };
          }),
      };
    }),
  };
}
