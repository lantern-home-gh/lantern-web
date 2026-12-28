// offline-chores.ts: a day of chores as the screens show it: the server's day with the completions and routine steps
// still waiting folded in, in queue order, each change marked as waiting and the balances moved by its points.

// Computed from the queue rather than written into the cache, so writes restored after a reload show the same way
// (docs/decisions/509-offline-chores.md).
"use client";

import { useQueries } from "@tanstack/react-query";
import {
  Temporal,
  type ChoreCompletion,
  type ChoreDay,
  type ChoreOccurrenceView,
  type DayRoutine,
  type SavingsGoal,
} from "@app/shared";
import { useOffline } from "./connectivity";
import { heldRead, type HeldRead } from "./offline-view";
import { usePendingWrites, type PendingWrite } from "./offline-writes";
import type { ChoreWriteVariables, RoutineStepVariables } from "./offline-writes-chores";
import { choreDayQuery, useChoreDay } from "./queries";
import { useNow } from "./use-now";

/** An occurrence as the screen shows it: waiting for the server while a queued write changes it. */
export type ChoreOccurrenceShown = ChoreOccurrenceView & { readonly pending?: true };

/** A routine as the screen shows it: waiting for the server while a queued step write changes it. */
export type RoutineShown = DayRoutine & { readonly pending?: true };

/** A day of chores as the screen shows it. */
export interface ChoreDayShown {
  readonly date: Temporal.PlainDate;
  readonly columns: readonly {
    readonly memberId: string;
    readonly occurrences: readonly ChoreOccurrenceShown[];
    readonly routines: readonly RoutineShown[];
  }[];
  readonly anyone: readonly ChoreOccurrenceShown[];
  readonly balances: Readonly<Record<string, number>>;
  /** Each member's savings goal (RWD-5), as the server read it: queued writes don't change goals. */
  readonly goals: Readonly<Record<string, SavingsGoal>>;
}

/**
 * A day as the cache may hold it. The offline cache restores a day as it was saved, without the schema's defaults, so
 * a day saved before goals (#728) has none: it reads as no one's (#787).
 */
export type CachedChoreDay = Omit<ChoreDay, "goals"> & { readonly goals?: ChoreDay["goals"] };

/**
 * The day with the waiting chore writes folded in. A completion shows in the column of the member it names, or among
 * anyone's, and earns its points at once unless it waits for approval; a skip shows skipped and earns nothing; an undo
 * takes back what was earned. An occurrence the
 * server already shows done stays as the server has it, since a replay never changes who did it (CHR-3).
 *
 * @param day - The day as the server last answered, or as the cache kept it.
 * @param pending - The chore writes still waiting, in queue order.
 * @returns The day as the screen shows it.
 */
export function applyPendingChoreWrites(
  day: CachedChoreDay,
  pending: readonly PendingWrite<ChoreWriteVariables>[],
): ChoreDayShown {
  const columns = day.columns.map((column) => ({
    ...column,
    occurrences: [...column.occurrences] as ChoreOccurrenceShown[],
  }));
  const anyone: ChoreOccurrenceShown[] = [...day.anyone];
  const balances: Record<string, number> = { ...day.balances };
  const earn = (completion: ChoreCompletion, points: number, sign: 1 | -1) => {
    if (completion.status !== "done" || !(completion.memberId in balances)) return;
    balances[completion.memberId] = (balances[completion.memberId] ?? 0) + sign * points;
  };
  for (const write of pending) {
    const verb = write.key[2];
    const { choreId, key, body, madeAt } = write.variables;
    const change = (occurrence: ChoreOccurrenceShown): ChoreOccurrenceShown => {
      if (verb === "complete" || verb === "skip") {
        if (occurrence.completion !== null || body.memberId === undefined) return occurrence;
        const completion: ChoreCompletion = {
          memberId: body.memberId,
          status:
            verb === "skip" ? "skipped" : occurrence.requiresApproval ? "pending_approval" : "done",
          completedAt: Temporal.Instant.from(madeAt),
        };
        earn(completion, occurrence.points, 1);
        return { ...occurrence, completion, pending: true };
      }
      if (verb !== "undo" || occurrence.completion === null) return occurrence;
      earn(occurrence.completion, occurrence.points, -1);
      return { ...occurrence, completion: null, pending: true };
    };
    const same = (occurrence: ChoreOccurrenceShown) =>
      occurrence.choreId === choreId && occurrence.key === key;
    // A member's own chore is in their column; anyone's is among anyone's, whoever did it.
    const own = columns.find((column) => column.memberId === body.memberId)?.occurrences;
    const list = own?.some(same) === true ? own : anyone;
    const index = list.findIndex(same);
    const found = list[index];
    if (found !== undefined) list[index] = change(found);
  }
  return { date: day.date, columns, anyone, balances, goals: day.goals ?? {} };
}

/**
 * The day with the waiting routine step writes folded in: each changes its routine's steps done, in the routine's
 * order, completes it with its points once every step is done, or takes that back.
 *
 * @param day - The day, with the chore writes folded in.
 * @param pending - The routine writes still waiting, in queue order; writes for other days change nothing.
 * @returns The day as the screen shows it.
 */
export function applyPendingRoutineWrites(
  day: ChoreDayShown,
  pending: readonly PendingWrite<RoutineStepVariables>[],
): ChoreDayShown {
  const balances: Record<string, number> = { ...day.balances };
  const columns = day.columns.map((column) => {
    const routines = column.routines.map((routine): RoutineShown => {
      let shown: RoutineShown = routine;
      for (const write of pending) {
        const { variables } = write;
        if (variables.routineId !== routine.routineId || variables.date !== day.date.toString()) {
          continue;
        }
        const marked = new Set(shown.completedStepIds);
        if (variables.done) marked.add(variables.stepId);
        else marked.delete(variables.stepId);
        const ids = shown.steps.filter((step) => marked.has(step.id)).map((step) => step.id);
        const complete = ids.length === shown.steps.length;
        if (complete !== (shown.completedAt !== null) && column.memberId in balances) {
          balances[column.memberId] =
            (balances[column.memberId] ?? 0) + (complete ? 1 : -1) * shown.points;
        }
        shown = {
          ...shown,
          completedStepIds: ids,
          completedAt: complete
            ? (shown.completedAt ?? Temporal.Instant.from(variables.madeAt))
            : null,
          pending: true,
        };
      }
      return shown;
    });
    return { ...column, routines };
  });
  return { ...day, columns, balances };
}

/**
 * The day's read as the screen may show it: the day asked for, never another standing in.
 *
 * @param query - The day's query, whose data may be the day before's while it loads (`keepPreviousData`).
 * @param query.data - What it holds.
 * @param query.isPending - Whether it has no answer of its own yet.
 * @param query.isFetching - Whether a request is under way.
 * @param date - The day asked for.
 * @param offline - Whether Lantern can't be reached.
 * @returns The day's answer, or why there is none.
 */
export function heldChoreDay<Day extends { readonly date: Temporal.PlainDate }>(
  query: {
    readonly data: Day | undefined;
    readonly isPending: boolean;
    readonly isFetching: boolean;
  },
  date: Temporal.PlainDate,
  offline: boolean,
): HeldRead<Day> {
  return heldRead(query, (day) => day.date.equals(date), offline);
}

/**
 * A day of chores as the screen shows it: the cached day, with the chore writes still waiting folded in. Another day's
 * answer never stands in for it: offline past midnight the day before would otherwise show as today, and a check on it
 * would complete yesterday's occurrence (DSP-8).
 *
 * @param date - The day.
 * @returns The day, or undefined while it isn't loaded; whether it is loading; and whether it can't load offline.
 */
export function useChoreDayView(date: Temporal.PlainDate): HeldRead<ChoreDayShown> {
  const day = heldChoreDay(useChoreDay(date), date, useOffline());
  const pending = usePendingWrites<ChoreWriteVariables>("chore");
  const steps = usePendingWrites<RoutineStepVariables>("routine");
  return {
    ...day,
    data:
      day.data === undefined
        ? undefined
        : applyPendingRoutineWrites(applyPendingChoreWrites(day.data, pending), steps),
  };
}

/**
 * Several days of chores as the screen shows them, each as {@link useChoreDayView} gives one: for the Chores screen's
 * week (#1283), which reads each of its seven days through the day's own query.
 *
 * @param dates - The days, in order.
 * @returns Each day as {@link useChoreDayView} would, in the same order.
 */
export function useChoreDaysView(dates: readonly Temporal.PlainDate[]): HeldRead<ChoreDayShown>[] {
  const results = useQueries({ queries: dates.map((date) => choreDayQuery(date)) });
  const offline = useOffline();
  const pending = usePendingWrites<ChoreWriteVariables>("chore");
  const steps = usePendingWrites<RoutineStepVariables>("routine");
  return results.map((result, index) => {
    const date = dates[index];
    const day =
      date === undefined
        ? { data: undefined, isPending: true, unavailableOffline: false }
        : heldChoreDay(result, date, offline);
    return {
      ...day,
      data:
        day.data === undefined
          ? undefined
          : applyPendingRoutineWrites(applyPendingChoreWrites(day.data, pending), steps),
    };
  });
}

/**
 * Keeps today's chores fetched, so the Chores screen opens and checks off with no signal (DSP-8). The shells call it.
 *
 * @param timeZone - The household's zone, whose today it is.
 * @param enabled - Whether to: not for the contributor, who reads no chores (APP-5).
 *
 * Side effects: the query, kept in the offline cache.
 */
export function useChoreWarmup(timeZone: string, enabled = true): void {
  useChoreDay(useNow(timeZone).toPlainDate(), enabled);
}
