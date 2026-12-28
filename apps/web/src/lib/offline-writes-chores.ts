// offline-writes-chores.ts: chore completions, skips, and routine steps as queued writes: made offline they pause, replay in
// order after a reload, and show at once through the day's overlay (offline-chores.ts).

// Each request is built from its variables alone, so a write restored from IndexedDB sends exactly what was made. A
// replay that meets newer state, such as anyone's chore done by someone else first, is refused, and the queue gives up
// on it with a notice, so the server's state stands (docs/decisions/509-offline-chores.md). The queue is
// offline-writes.ts.
"use client";

import type { QueryClient } from "@tanstack/react-query";
import {
  apiFetch,
  routineRunSchema,
  choreCompletionResultSchema,
  nowInstant,
  occurrenceWriteSchema,
  type ChoreCompletionResult,
  type RoutineRun,
  type ChoreOccurrenceView,
  type OccurrenceWrite,
} from "@app/shared";
import { requestRefresh } from "./change-stream";
import { QUEUED_DEFAULTS, sendQueued, useOfflineWrite, type Queued } from "./offline-writes";
import { queryKeys } from "./query-keys";

/** The chore writes, by mutation key. These never change: a write queued under a key replays under it. */
export const CHORE_WRITES = {
  complete: ["offline-write", "chore", "complete"],
  undo: ["offline-write", "chore", "undo"],
  /** An adult skipping an occurrence (#2033): settled with no points. */
  skip: ["offline-write", "chore", "skip"],
} as const;

/** The routine writes, by mutation key: a step marked done or not. */
export const ROUTINE_WRITES = { step: ["offline-write", "routine", "step"] } as const;

/** What a routine step's write carries besides the queue's own fields. */
export interface RoutineStepVariables {
  readonly routineId: string;
  /** The day, `2031-03-12`. */
  readonly date: string;
  readonly stepId: string;
  readonly done: boolean;
  /** When it was pressed, as an ISO instant: the overlay's completion time until the server's answer. */
  readonly madeAt: string;
}

/** What a write needs of its occurrence: which it is, and its title for the notice if the server refuses it. */
type Occurrence = Pick<ChoreOccurrenceView, "choreId" | "key" | "title">;

/** What a chore write carries besides the queue's own fields. */
export interface ChoreWriteVariables {
  readonly choreId: string;
  /** The occurrence's key: its date, with its time for a chore that has them. */
  readonly key: string;
  /** Who did it, or whose turn or copy is skipped. */
  readonly body: OccurrenceWrite;
  /** When it was pressed, as an ISO instant: the overlay shows it until the server's answer replaces it. */
  readonly madeAt: string;
}

/**
 * Registers what each chore write does, so a write restored from the offline cache can run after a reload. Called
 * once per query client, before the cache is restored.
 *
 * @param client - The query client.
 */
export function registerChoreWrites(client: QueryClient): void {
  // Every write ends by refetching the days, which brings the server's completion, who it credited, and the balances;
  // in one batch with the write's `chore` and `points` notices (`requestRefresh`).
  const settle = () => requestRefresh(client, [queryKeys.chores.all]);
  for (const verb of ["complete", "undo", "skip"] as const) {
    client.setMutationDefaults<ChoreCompletionResult, Error, ChoreWriteVariables & Queued>(
      CHORE_WRITES[verb],
      {
        ...QUEUED_DEFAULTS,
        mutationFn: (v) =>
          sendQueued(v, ({ headers, signal }) =>
            apiFetch(
              choreCompletionResultSchema,
              `/chores/${v.choreId}/occurrences/${encodeURIComponent(v.key)}/${verb}`,
              { method: "POST", body: v.body, headers, signal },
            ),
          ),
        onSettled: settle,
      },
    );
  }
  client.setMutationDefaults<RoutineRun, Error, RoutineStepVariables & Queued>(
    ROUTINE_WRITES.step,
    {
      ...QUEUED_DEFAULTS,
      mutationFn: (v) =>
        sendQueued(v, ({ headers, signal }) =>
          apiFetch(routineRunSchema, `/routines/${v.routineId}/runs/${v.date}/steps/${v.stepId}`, {
            method: "POST",
            body: { done: v.done },
            headers,
            signal,
          }),
        ),
      onSettled: settle,
    },
  );
}

/**
 * The queued routine writes for a screen.
 *
 * @returns `mark`, given the routine (its name for the notice if the server refuses), the day, the step, and its
 *   state, resolving once the write is saved or queued and rejecting when the server refuses it.
 */
export function useRoutineWrites() {
  const step = useOfflineWrite<RoutineStepVariables>(ROUTINE_WRITES.step);
  return {
    mark: (
      routine: { readonly routineId: string; readonly name: string },
      date: string,
      stepId: string,
      done: boolean,
    ) =>
      step.mutateAsync({
        routineId: routine.routineId,
        date,
        stepId,
        done,
        madeAt: nowInstant().toString(),
        label: routine.name,
      }),
  };
}

/**
 * The queued chore writes for a screen. Each names who did it, so the overlay shows it in their column at once.
 *
 * @returns `complete`, `undo`, and `skip`, each given the occurrence and who did it or whose it is (none for anyone's
 *   undo, or where the server implies it), resolving once the write is saved or queued and rejecting when the server
 *   refuses it, which the queue's notice reports.
 * @throws ZodError from either, for a member id that isn't one.
 */
export function useChoreWrites() {
  const complete = useOfflineWrite<ChoreWriteVariables>(CHORE_WRITES.complete);
  const undo = useOfflineWrite<ChoreWriteVariables>(CHORE_WRITES.undo);
  const skip = useOfflineWrite<ChoreWriteVariables>(CHORE_WRITES.skip);
  const variables = (occurrence: Occurrence, memberId: string | undefined) => ({
    choreId: occurrence.choreId,
    key: occurrence.key,
    body: occurrenceWriteSchema.parse(memberId === undefined ? {} : { memberId }),
    madeAt: nowInstant().toString(),
    label: occurrence.title,
  });
  return {
    complete: (occurrence: Occurrence, memberId?: string) =>
      complete.mutateAsync(variables(occurrence, memberId)),
    undo: (occurrence: Occurrence, memberId?: string) =>
      undo.mutateAsync(variables(occurrence, memberId)),
    skip: (occurrence: Occurrence, memberId?: string) =>
      skip.mutateAsync(variables(occurrence, memberId)),
  };
}
