// offline-habits.test.ts: waiting habit logs folded into the cached habits on a day: that day's count and its period's
// progress, and today's progress and streak, the last log for a day winning, today or a day before.

import { Temporal, type Habit } from "@app/shared";
import { describe, expect, it } from "vitest";
import { applyPendingHabitWrites } from "./offline-habits";
import { HABIT_WRITES } from "./offline-writes-habits";

const day = (text: string) => Temporal.PlainDate.from(text);

// Weeks start on Monday; today is Wednesday 12 March 2031.
const TODAY = day("2031-03-12");
const MONDAY = 1;

/** Five reads a week: three last week, and four so far this week, one of them today. */
const HABIT: Habit = {
  id: "019a0000-de30-7000-801a-000000000001",
  memberId: "019a0000-de30-7000-8001-000000000003",
  title: "Read",
  emoji: "📚",
  target: 5,
  period: "week",
  points: 1,
  active: true,
  todayCount: 1,
  progress: { count: 4, target: 5, met: false },
  streak: { current: 2, longest: 3 },
  recent: [
    { date: day("2031-03-04"), count: 3 },
    { date: day("2031-03-10"), count: 1 },
    { date: day("2031-03-11"), count: 2 },
    { date: day("2031-03-12"), count: 1 },
  ],
};

const write = (count: number, date = "2031-03-12", habitId = HABIT.id) => ({
  key: HABIT_WRITES.log,
  variables: { habitId, date, count },
});

/**
 * The habit as the screen shows it on a day.
 *
 * @param shown - The day shown.
 * @param pending - The waiting logs.
 * @param habit - The habit as the server last read it.
 * @returns The habit shown.
 */
const shownOn = (
  shown: Temporal.PlainDate,
  pending: ReturnType<typeof write>[] = [],
  habit: Habit = HABIT,
) => applyPendingHabitWrites([habit], pending, shown, TODAY, MONDAY)[0];

describe("applyPendingHabitWrites", () => {
  it("shows a waiting log today at once: the count, the week's progress, and the streak once it's met", () => {
    expect(shownOn(TODAY, [write(2)])).toMatchObject({
      todayCount: 2,
      progress: { count: 5, target: 5, met: true },
      streak: { current: 3, longest: 3 },
      dayCount: 2,
      dayProgress: { count: 5, target: 5, met: true },
      pending: true,
    });
  });

  it("takes the last of several logs, and gives the streak back when the period falls short again", () => {
    const met: Habit = {
      ...HABIT,
      todayCount: 2,
      progress: { count: 5, target: 5, met: true },
      streak: { current: 3, longest: 3 },
      recent: HABIT.recent.map((log) => (log.date.equals(TODAY) ? { ...log, count: 2 } : log)),
    };
    expect(shownOn(TODAY, [write(3), write(1)], met)).toMatchObject({
      todayCount: 1,
      progress: { count: 4, met: false },
      streak: { current: 2, longest: 3 },
    });
  });

  // RWD-6, #1052: a day someone forgot to log, earlier this week, counts towards this week.
  it("logs a forgotten day earlier this week: that day's count, and this week's progress and streak", () => {
    expect(shownOn(day("2031-03-10"), [write(2, "2031-03-10")])).toMatchObject({
      todayCount: 1,
      progress: { count: 5, met: true },
      streak: { current: 3 },
      dayCount: 2,
      dayProgress: { count: 5, met: true },
      pending: true,
    });
  });

  // RWD-6, #1052: a day in an earlier week shows that week's progress, and leaves this week's and the streak to the
  // server, since a met week before can join two streaks.
  it("logs a forgotten day last week: that week's progress, with this week's and the streak as they were", () => {
    expect(shownOn(day("2031-03-05"), [write(2, "2031-03-05")])).toMatchObject({
      progress: HABIT.progress,
      streak: HABIT.streak,
      dayCount: 2,
      dayProgress: { count: 5, met: true },
      pending: true,
    });
  });

  it("shows a day before from the recent logs alone, waiting only for its own day's log", () => {
    const shown = shownOn(day("2031-03-04"), [write(2)]);
    expect(shown).toMatchObject({ dayCount: 3, dayProgress: { count: 3, met: false } });
    expect(shown?.pending).toBeUndefined();
    expect(shownOn(day("2031-03-06"))).toMatchObject({
      dayCount: 0,
      dayProgress: { count: 3, met: false },
      progress: HABIT.progress,
      streak: HABIT.streak,
    });
  });

  it("leaves a habit alone for another habit's log", () => {
    expect(
      shownOn(TODAY, [write(4, "2031-03-12", "019a0000-de30-7000-801a-000000000002")]),
    ).toMatchObject({ todayCount: 1, progress: HABIT.progress, dayCount: 1 });
  });
});
