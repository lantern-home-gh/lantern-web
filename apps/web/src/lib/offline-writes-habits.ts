// offline-writes-habits.ts: a habit's day logged as a queued write: made offline it pauses, replays in order after a
// reload, and shows at once through the habits' overlay (offline-habits.ts).

// A log is the day's count, a state, so a replay that meets the server again changes nothing it already has; each
// request is built from its variables alone, so a write restored from IndexedDB sends exactly what was made.
"use client";

import type { QueryClient } from "@tanstack/react-query";
import { apiFetch, habitSchema, type Habit } from "@app/shared";
import { requestRefresh } from "./change-stream";
import { QUEUED_DEFAULTS, sendQueued, useOfflineWrite, type Queued } from "./offline-writes";
import { queryKeys } from "./query-keys";

/** The habit writes, by mutation key. These never change: a write queued under a key replays under it. */
export const HABIT_WRITES = { log: ["offline-write", "habit", "log"] } as const;

/** What a habit log carries besides the queue's own fields. */
export interface HabitLogVariables {
  readonly habitId: string;
  /** The day, `2031-03-12`. */
  readonly date: string;
  /** The day's count, as a state. */
  readonly count: number;
}

/**
 * Registers what a habit log does, so one restored from the offline cache can run after a reload. Called once per
 * query client, before the cache is restored.
 *
 * @param client - The query client.
 */
export function registerHabitWrites(client: QueryClient): void {
  client.setMutationDefaults<Habit, Error, HabitLogVariables & Queued>(HABIT_WRITES.log, {
    ...QUEUED_DEFAULTS,
    mutationFn: (v) =>
      sendQueued(v, ({ headers, signal }) =>
        apiFetch(habitSchema, `/habits/${v.habitId}/logs/${v.date}`, {
          method: "PUT",
          body: { count: v.count },
          headers,
          signal,
        }),
      ),
    // The habits bring the server's progress and streak; the days of chores, the balance the points moved. In one
    // batch with the write's `habit` and `points` notices (`requestRefresh`).
    onSettled: () => requestRefresh(client, [queryKeys.habits.list, queryKeys.chores.all]),
  });
}

/**
 * The queued habit writes for a screen.
 *
 * @returns `log`, given the habit (its title for the notice if the server refuses), the day, and the day's count,
 *   resolving once the write is saved or queued and rejecting when the server refuses it.
 */
export function useHabitWrites() {
  const log = useOfflineWrite<HabitLogVariables>(HABIT_WRITES.log);
  return {
    log: (habit: Pick<Habit, "id" | "title">, date: string, count: number) =>
      log.mutateAsync({ habitId: habit.id, date, count, label: habit.title }),
  };
}
