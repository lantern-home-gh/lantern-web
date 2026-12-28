// day.ts: a day's chores as the Chores screen shows them: each member's occurrences and anyone's, with what was done
// and by whom, and on today the times still owed from earlier days.

import {
  Temporal,
  nowInstant,
  type ChoreCompletion,
  type ChoreDay,
  type ChoreOccurrenceView,
  type DayRoutine,
} from "@app/shared";
import type { Db } from "../db";
import { fromPlainDate, toInstant, toPlainDate } from "../db/dates";
import { getHouseholdIntl } from "../household/household";
import { authorize } from "../permissions";
import type { Principal } from "../principal";
import { ROUTINE_STEPS, ruleDays, toRoutineStep } from "../routines/routines";
import { savingsGoalsOf } from "../rewards/goals";
import { doneSteps } from "../routines/runs";
import {
  ROLLOVER_DAYS,
  assigneesFor,
  compareOccurrences,
  householdDate,
  occurrenceKey,
  occurrencesBetween,
  owedOccurrences,
  type ChoreOccurrence,
  type ChoreSchedule,
  turnUnknown,
} from "./schedule";

/** What a completion row brings to the day. */
interface CompletionRow {
  readonly choreId: string;
  readonly occurrenceDate: Date;
  readonly occurrenceTime: string | null;
  readonly memberId: string;
  readonly status: ChoreCompletion["status"];
  readonly completedAt: Date;
}

/**
 * The day's chores (CHR-2, CHR-3), worked out by the engine from the chores and the completions near the day.
 *
 * - **Columns:** each active member who does chores (not the contributor), in the household's order. A rotating chore's
 *   occurrence is in its turn's column; one without rotation is in each assignee's, each their own; one without
 *   assignees is anyone's, in its own list.
 * - **Owed times:** on today, a chore that rolls over adds its unsettled times from earlier days, marked overdue, first
 *   in their column; a settled one is gone. A past or future day shows only its own.
 * - **A display** leaves out the chores that don't show on displays (#535).
 * - **Routines** (CHR-5): each column has its member's active routines on the day, in the order they were made, with the
 *   day's run of them.
 * - **Goals** (RWD-5): each member's savings goal, if they have one still standing, beside their balance.
 *
 * @param db - The database client.
 * @param principal - Anyone in the household (`records.read`: not the contributor).
 * @param date - The day; today, by the household's clock, without one.
 * @returns The day.
 * @throws ForbiddenError for a login without a member.
 */
export async function choreDay(
  db: Db,
  principal: Principal,
  date?: Temporal.PlainDate,
): Promise<ChoreDay> {
  authorize(principal, "records.read");
  const { timeZone } = await getHouseholdIntl(db);
  const today = householdDate(nowInstant(), timeZone);
  const day = date ?? today;
  const onDisplay = principal.kind === "device" || principal.kind === "device-elevated";
  const [chores, members, completions, sums, routines] = await Promise.all([
    db.chore.findMany({
      where: { deletedAt: null, active: true, ...(onDisplay ? { showOnDisplay: true } : {}) },
      include: { assignees: { orderBy: { position: "asc" } } },
      orderBy: { createdAt: "asc" },
    }),
    db.member.findMany({
      where: { active: true, role: { not: "contributor" } },
      orderBy: { sortOrder: "asc" },
      select: { id: true },
    }),
    db.choreCompletion.findMany({
      where: {
        occurrenceDate: {
          gte: fromPlainDate(day.subtract({ days: ROLLOVER_DAYS })),
          lte: fromPlainDate(day),
        },
      },
    }),
    db.pointEntry.groupBy({ by: ["memberId"], _sum: { delta: true } }),
    db.routine.findMany({
      where: { deletedAt: null, active: true },
      include: {
        steps: ROUTINE_STEPS,
        runs: { where: { date: fromPlainDate(day) } },
      },
      orderBy: { createdAt: "asc" },
    }),
  ]);

  // A member's own completion of an occurrence, and anyone's: whoever did it.
  const byMember = new Map<string, CompletionRow>();
  const byAnyone = new Map<string, CompletionRow>();
  for (const row of completions) {
    const key = occurrenceKey({
      date: toPlainDate(row.occurrenceDate),
      time: row.occurrenceTime === null ? null : Temporal.PlainTime.from(row.occurrenceTime),
    });
    byMember.set(`${row.choreId}/${key}/${row.memberId}`, row);
    byAnyone.set(`${row.choreId}/${key}`, row);
  }

  const columns = new Map<string, ChoreOccurrenceView[]>(members.map((member) => [member.id, []]));
  const anyone: ChoreOccurrenceView[] = [];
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
    // A rotating chore owes nothing from before its turns last restarted: that order isn't kept (#503).
    const since =
      chore.rotation === "round_robin" &&
      Temporal.PlainDate.compare(turns.rotationStartedOn, schedule.startsOn) > 0
        ? turns.rotationStartedOn
        : schedule.startsOn;
    const owed = day.equals(today)
      ? owedOccurrences(schedule, chore.missedPolicy, day, () => false, since)
      : [];
    const view = (
      occurrence: ChoreOccurrence,
      overdue: boolean,
      completion: CompletionRow | undefined,
    ): ChoreOccurrenceView => ({
      choreId: chore.id,
      key: occurrenceKey(occurrence),
      title: chore.title,
      emoji: chore.emoji,
      date: occurrence.date,
      time: occurrence.time?.toString({ smallestUnit: "minute" }) ?? null,
      points: chore.points,
      requiresApproval: chore.requiresApproval,
      overdue,
      completion:
        completion === undefined
          ? null
          : {
              memberId: completion.memberId,
              status: completion.status,
              completedAt: toInstant(completion.completedAt),
            },
    });
    const place = (occurrence: ChoreOccurrence, overdue: boolean) => {
      const key = occurrenceKey(occurrence);
      // Whose turn a day before the turns last restarted was isn't kept: it went to the first assignee, so someone else
      // could do a day already done and be credited again (#1348). Done, it shows with whoever did it; not done, with
      // nobody. Times owed start at the restart, so none of them is one of these.
      if (turnUnknown(turns, occurrence)) {
        const completion = byAnyone.get(`${chore.id}/${key}`);
        if (completion !== undefined) {
          columns.get(completion.memberId)?.push(view(occurrence, overdue, completion));
        }
        return;
      }
      const assignees = assigneesFor(schedule, turns, occurrence);
      if (assignees.length === 0) {
        const completion = byAnyone.get(`${chore.id}/${key}`);
        if (!(overdue && completion !== undefined)) {
          anyone.push(view(occurrence, overdue, completion));
        }
        return;
      }
      for (const memberId of assignees) {
        const completion = byMember.get(`${chore.id}/${key}/${memberId}`);
        if (!(overdue && completion !== undefined)) {
          columns.get(memberId)?.push(view(occurrence, overdue, completion));
        }
      }
    };
    for (const occurrence of owed) place(occurrence, true);
    for (const occurrence of occurrencesBetween(schedule, day, day)) place(occurrence, false);
  }

  const routinesOf = new Map<string, DayRoutine[]>();
  for (const routine of routines) {
    if (!ruleDays(routine.daysRrule).includes(day.dayOfWeek)) continue;
    const run = routine.runs[0];
    const list = routinesOf.get(routine.memberId) ?? [];
    list.push({
      routineId: routine.id,
      name: routine.name,
      windowStart: routine.windowStart,
      windowEnd: routine.windowEnd,
      points: routine.pointsOnComplete,
      steps: routine.steps.map(toRoutineStep),
      completedStepIds: run === undefined ? [] : doneSteps(run.completedStepIds, routine.steps),
      completedAt: run?.completedAt == null ? null : toInstant(run.completedAt),
    });
    routinesOf.set(routine.memberId, list);
  }

  const balances = new Map(sums.map((sum) => [sum.memberId, sum._sum.delta ?? 0]));
  return {
    date: day,
    columns: members.map((member) => ({
      memberId: member.id,
      occurrences: inOrder(columns.get(member.id) ?? []),
      routines: routinesOf.get(member.id) ?? [],
    })),
    anyone: inOrder(anyone),
    balances: Object.fromEntries(
      members.map((member) => [member.id, balances.get(member.id) ?? 0]),
    ),
    goals: await savingsGoalsOf(
      db,
      members.map((member) => member.id),
    ),
  };
}

/**
 * A column's order: owed times first, oldest first, then the day's, an untimed one first and the rest by time, a tie
 * by title.
 *
 * @param views - The column's occurrences.
 * @returns The same, in order.
 */
function inOrder(views: readonly ChoreOccurrenceView[]): ChoreOccurrenceView[] {
  const asOccurrence = (view: ChoreOccurrenceView): ChoreOccurrence => ({
    date: view.date,
    time: view.time === null ? null : Temporal.PlainTime.from(view.time),
  });
  return [...views].sort(
    (a, b) =>
      Number(b.overdue) - Number(a.overdue) ||
      compareOccurrences(asOccurrence(a), asOccurrence(b)) ||
      a.title.localeCompare(b.title),
  );
}
