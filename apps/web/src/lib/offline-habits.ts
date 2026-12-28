// offline-habits.ts: the habits as the screens show them on a day: the cached habits, with the logs still waiting to be
// sent folded in, so a tap shows its count, progress, and streak at once, online or not, today or a day before.

import { Temporal, habitProgress, type Habit, type HabitLog } from "@app/shared";
import { usePendingWrites, type PendingWrite } from "./offline-writes";
import type { HabitLogVariables } from "./offline-writes-habits";
import { useHabits } from "./queries";

/** A habit as a screen shows it on one day, with the waiting logs folded in. */
export type HabitShown = Habit & {
  /** The shown day's count. */
  readonly dayCount: number;
  /** The progress in the shown day's period: "3 of 5" that week. */
  readonly dayProgress: Habit["progress"];
  /** Whether a log for the shown day waits to be sent (DSP-8). */
  readonly pending?: true;
};

/**
 * The habits as they stand on a day, with the waiting logs folded in, in queue order, the last for a habit and day
 * winning. The day's count and its period's progress come from the habit's recent logs, which reach back over every
 * day that can be logged; the server's answer replaces all of it.
 *
 * Why the streak moves only with today's period: a log in an earlier period can join two streaks or break one, which
 * takes the habit's whole history, so it waits for the server's count. Today's period met or no longer met moves the
 * current streak by one, as the server will.
 *
 * @param habits - The habits, as the server last read them.
 * @param pending - The logs still waiting.
 * @param day - The day shown, today or one of the days before that can still be logged.
 * @param today - Today, on the household's clock.
 * @param weekStart - The household's week start, which cuts a weekly habit's periods.
 * @returns The habits to show.
 */
export function applyPendingHabitWrites(
  habits: readonly Habit[],
  pending: readonly PendingWrite<HabitLogVariables>[],
  day: Temporal.PlainDate,
  today: Temporal.PlainDate,
  weekStart: number,
): HabitShown[] {
  const latest = new Map<string, Map<string, number>>();
  for (const { variables } of pending) {
    const days = latest.get(variables.habitId) ?? new Map<string, number>();
    days.set(variables.date, variables.count);
    latest.set(variables.habitId, days);
  }
  return habits.map((habit) => {
    const rule = { period: habit.period, target: habit.target, weekStart };
    const waiting = latest.get(habit.id) ?? new Map<string, number>();
    const logs: HabitLog[] = [
      ...habit.recent.filter((log) => !waiting.has(log.date.toString())),
      ...Array.from(waiting, ([date, count]) => ({ date: Temporal.PlainDate.from(date), count })),
    ];
    const countOn = (date: Temporal.PlainDate) =>
      logs.find((log) => log.date.equals(date))?.count ?? 0;
    const progress = waiting.size === 0 ? habit.progress : habitProgress(logs, rule, today);
    const current =
      habit.streak.current + (progress.met === habit.progress.met ? 0 : progress.met ? 1 : -1);
    return {
      ...habit,
      todayCount: countOn(today),
      progress,
      streak: { current, longest: Math.max(habit.streak.longest, current) },
      dayCount: countOn(day),
      dayProgress: habitProgress(logs, rule, day),
      ...(waiting.has(day.toString()) ? { pending: true as const } : {}),
    };
  });
}

/**
 * The habits as a screen shows them on a day: the cached habits, with the waiting logs folded in.
 *
 * @param day - The day shown, today or one of the days before that can still be logged.
 * @param today - Today, on the household's clock.
 * @param weekStart - The household's week start.
 * @param enabled - False while points are off, or for the contributor.
 * @returns The habits, or undefined before they have ever loaded.
 */
export function useHabitsView(
  day: Temporal.PlainDate,
  today: Temporal.PlainDate,
  weekStart: number,
  enabled = true,
): HabitShown[] | undefined {
  const habits = useHabits(enabled);
  const pending = usePendingWrites<HabitLogVariables>("habit");
  return habits.data === undefined
    ? undefined
    : applyPendingHabitWrites(habits.data, pending, day, today, weekStart);
}
