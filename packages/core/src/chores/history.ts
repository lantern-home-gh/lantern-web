// history.ts: what members did with their chores over a span of days, for the adults' History page: each day's chores
// due and done, anyone's they did, the ones missed, and the points chores and routines earned.

import { Temporal, nowInstant, type ChoreHistory } from "@app/shared";
import type { Db } from "../db";
import { fromInstant, fromPlainDate, toInstant, toPlainDate } from "../db/dates";
import { ValidationFailedError } from "../errors";
import { getHouseholdIntl } from "../household/household";
import { authorize } from "../permissions";
import type { Principal } from "../principal";
import {
  assigneesFor,
  turnUnknown,
  householdDate,
  occurrenceKey,
  occurrencesBetween,
  type ChoreSchedule,
} from "./schedule";

/** The longest span a history covers. */
export const MAX_HISTORY_DAYS = 31;

/** The most missed chores a member's history lists, newest first. */
const MAX_MISSED = 50;

/** The completion states that count as done: waiting for approval was still done. */
const DONE = new Set(["done", "approved", "pending_approval"]);

/**
 * The history of a span of days (CHR-6), worked out by the engine from the chores and their completions, as the day
 * read is. Days after today count nothing; a day's chore with no completion before today is missed.
 *
 * - **Due** is a member's own occurrences: their turn of a rotating chore, or their copy of a shared one. Anyone's
 *   chores are no one's to do, so what a member did of them is counted on its own.
 * - **Skipped** times (#2033) count as neither due nor missed: an adult excused them.
 * - **Chores as they are now:** a paused chore counts nothing, a deleted one counts only before it was deleted, and a
 *   rotating chore's turns before its last restart follow the new order, since the old one isn't kept (#503).
 * - **Points** are the chores' and routines' entries in the span, undos taken off, by the household's clock.
 *
 * @param db - The database client.
 * @param principal - Anyone in the household (`records.read`: not the contributor).
 * @param start - The first day.
 * @param end - The last day, up to 31 days on.
 * @returns Each member who does chores, in the household's order; for a display, counting only chores shown on displays.
 * @throws ForbiddenError; ValidationFailedError (`invalid_range`) for a span that ends before it starts or runs long.
 */
export async function choreHistory(
  db: Db,
  principal: Principal,
  start: Temporal.PlainDate,
  end: Temporal.PlainDate,
): Promise<ChoreHistory> {
  authorize(principal, "records.read");
  const length = start.until(end, { largestUnit: "days" }).days + 1;
  if (length < 1 || length > MAX_HISTORY_DAYS) {
    throw new ValidationFailedError("A history spans 1 to 31 days.", "invalid_range");
  }
  const { timeZone } = await getHouseholdIntl(db);
  const today = householdDate(nowInstant(), timeZone);
  const last = Temporal.PlainDate.compare(end, today) > 0 ? today : end;
  const from = start.toZonedDateTime(timeZone).toInstant();
  const until = end.add({ days: 1 }).toZonedDateTime(timeZone).toInstant();
  // A display counts only chores shown on displays, as its Chores screen does (#1353).
  const onDisplay = principal.kind === "device" || principal.kind === "device-elevated";
  const [chores, members, completions, points] = await Promise.all([
    db.chore.findMany({
      where: {
        active: true,
        OR: [{ deletedAt: null }, { deletedAt: { gt: fromInstant(from) } }],
        ...(onDisplay ? { showOnDisplay: true } : {}),
      },
      include: { assignees: { orderBy: { position: "asc" } } },
    }),
    db.member.findMany({
      where: { active: true, role: { not: "contributor" } },
      orderBy: { sortOrder: "asc" },
      select: { id: true },
    }),
    db.choreCompletion.findMany({
      where: { occurrenceDate: { gte: fromPlainDate(start), lte: fromPlainDate(end) } },
    }),
    db.pointEntry.groupBy({
      by: ["memberId"],
      where: {
        // A reversal counts only when it takes back a chore's or routine's points: habit logs and to-do stars reverse
        // with the same reason, and their negatives were taken off while their credits were left out (#1371).
        OR: [
          { reason: { in: ["chore", "routine"] } },
          { reason: "reversal", refType: { in: ["chore_occurrence", "routine_run"] } },
        ],
        createdAt: { gte: fromInstant(from), lt: fromInstant(until) },
      },
      _sum: { delta: true },
    }),
  ]);

  // Whose each completion is, by its chore, occurrence, and member.
  const keyOf = (row: (typeof completions)[number]) => {
    const key = occurrenceKey({
      date: toPlainDate(row.occurrenceDate),
      time: row.occurrenceTime === null ? null : Temporal.PlainTime.from(row.occurrenceTime),
    });
    return `${row.choreId}/${key}/${row.memberId}`;
  };
  const done = new Set(completions.filter((row) => DONE.has(row.status)).map(keyOf));
  // A time an adult skipped (#2033) was excused: it counts as neither due nor missed, so it never lowers the rate.
  const skipped = new Set(completions.filter((row) => row.status === "skipped").map(keyOf));
  const days = Array.from({ length }, (_, offset) => start.add({ days: offset }));
  const tally = new Map(
    members.map((member) => [
      member.id,
      {
        days: days.map((date) => ({ date, due: 0, done: 0 })),
        anyone: 0,
        missed: [] as ChoreHistory["members"][number]["missed"],
      },
    ]),
  );
  for (const chore of chores) {
    const schedule: ChoreSchedule = {
      rrule: chore.scheduleRrule,
      startsOn: toPlainDate(chore.startsOn),
      dueTimes: chore.dueTimes.map((time) => Temporal.PlainTime.from(time)),
    };
    const turns = {
      rotation: chore.rotation,
      assigneeIds: chore.assignees.map((assignee) => assignee.memberId),
      rotationStartedOn: toPlainDate(chore.rotationStartedOn),
    };
    const deletedOn =
      chore.deletedAt === null
        ? null
        : toInstant(chore.deletedAt).toZonedDateTimeISO(timeZone).toPlainDate();
    for (const occurrence of occurrencesBetween(schedule, start, last)) {
      if (deletedOn !== null && Temporal.PlainDate.compare(occurrence.date, deletedOn) >= 0) {
        continue;
      }
      const key = `${chore.id}/${occurrenceKey(occurrence)}`;
      const index = occurrence.date.since(start).days;
      // Before the turns last restarted the turn isn't known (#1348): a day done counts, due and done, for whoever did
      // it; one not done counts for nobody, rather than as the first assignee's miss.
      if (turnUnknown(turns, occurrence)) {
        for (const [memberId, member] of tally) {
          const day = member.days[index];
          if (day !== undefined && done.has(`${key}/${memberId}`)) {
            day.due += 1;
            day.done += 1;
          }
        }
        continue;
      }
      const assignees = assigneesFor(schedule, turns, occurrence);
      if (assignees.length === 0) {
        for (const [memberId, member] of tally) {
          if (done.has(`${key}/${memberId}`)) member.anyone += 1;
        }
        continue;
      }
      for (const memberId of assignees) {
        const member = tally.get(memberId);
        const day = member?.days[index];
        if (member === undefined || day === undefined || skipped.has(`${key}/${memberId}`)) {
          continue;
        }
        day.due += 1;
        if (done.has(`${key}/${memberId}`)) {
          day.done += 1;
        } else if (Temporal.PlainDate.compare(occurrence.date, today) < 0) {
          member.missed.push({
            choreId: chore.id,
            title: chore.title,
            emoji: chore.emoji,
            date: occurrence.date,
            time: occurrence.time?.toString({ smallestUnit: "minute" }) ?? null,
          });
        }
      }
    }
  }
  const earned = new Map(points.map((row) => [row.memberId, row._sum.delta ?? 0]));
  return {
    start,
    end,
    members: members.map((member) => {
      const entry = tally.get(member.id);
      const memberDays = entry?.days ?? [];
      return {
        memberId: member.id,
        due: memberDays.reduce((sum, day) => sum + day.due, 0),
        done: memberDays.reduce((sum, day) => sum + day.done, 0),
        anyone: entry?.anyone ?? 0,
        points: earned.get(member.id) ?? 0,
        days: memberDays,
        missed: (entry?.missed ?? [])
          .sort(
            (a, b) =>
              Temporal.PlainDate.compare(b.date, a.date) ||
              (b.time ?? "").localeCompare(a.time ?? ""),
          )
          .slice(0, MAX_MISSED),
      };
    }),
  };
}
