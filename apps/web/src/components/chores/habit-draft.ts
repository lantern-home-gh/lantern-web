// habit-draft.ts: a habit as its form holds it while it's being written: a new one's starting values, a stored one read
// in, what has to be right before it can be saved, and the API's bodies for saving it.

import type { Habit, HabitUpdate, NewHabit } from "@app/shared";

/** The most a target can be, and the most stars a count earns, as the API allows. */
export const MAX_TARGET = 100;
export const MAX_HABIT_POINTS = 1000;

/** A habit being written. The target is kept as typed, so the field can be cleared while it's changed. */
export interface HabitDraft {
  /** Whose it is; empty until picked. */
  readonly memberId: string;
  readonly title: string;
  readonly emoji: string | null;
  /** The count that meets a period, as typed. */
  readonly target: string;
  readonly period: Habit["period"];
  /** Stars for each count logged. */
  readonly points: number;
  /** Off pauses it; offered for a stored habit. */
  readonly active: boolean;
}

/** A field the check before saving found wrong. */
export type HabitDraftError = "member" | "title" | "target";

/**
 * A new habit's draft: once a day, no stars.
 *
 * @param memberId - Whose it is, if known.
 * @returns The draft.
 */
export function emptyHabitDraft(memberId = ""): HabitDraft {
  return { memberId, title: "", emoji: null, target: "1", period: "day", points: 0, active: true };
}

/**
 * A stored habit, read into a draft.
 *
 * @param habit - The habit.
 * @returns Its draft.
 */
export function habitDraftOf(habit: Habit): HabitDraft {
  return {
    memberId: habit.memberId,
    title: habit.title,
    emoji: habit.emoji,
    target: String(habit.target),
    period: habit.period,
    points: habit.points,
    active: habit.active,
  };
}

/**
 * The target typed, within its bounds.
 *
 * @param text - What was typed.
 * @returns The number, or null when it isn't one from 1 to {@link MAX_TARGET}.
 */
function targetOf(text: string): number | null {
  if (!/^\d+$/u.test(text.trim())) return null;
  const value = Number(text.trim());
  return value >= 1 && value <= MAX_TARGET ? value : null;
}

/**
 * What has to be put right before saving: whose it is, a title, and a target from 1 to 100.
 *
 * @param draft - The draft.
 * @returns The first field that's wrong, or null.
 */
export function habitDraftError(draft: HabitDraft): HabitDraftError | null {
  if (draft.memberId === "") return "member";
  if (draft.title.trim() === "") return "title";
  if (targetOf(draft.target) === null) return "target";
  return null;
}

/**
 * The body that adds a habit.
 *
 * @param draft - A draft without errors.
 * @param id - The id minted for it, so a save tried again makes one habit.
 * @returns The body.
 */
export function newHabitBody(draft: HabitDraft, id: string): NewHabit {
  return {
    id,
    memberId: draft.memberId,
    title: draft.title.trim(),
    emoji: draft.emoji,
    target: targetOf(draft.target) ?? 1,
    period: draft.period,
    points: draft.points,
  };
}

/**
 * The body that changes a stored habit: only the fields that differ from it.
 *
 * @param habit - The habit as the editor opened it, not as it is now, so a field changed elsewhere since isn't
 *   sent back.
 * @param draft - A draft without errors.
 * @returns The change, or null when nothing changed.
 */
export function habitUpdateOf(habit: Habit, draft: HabitDraft): HabitUpdate | null {
  const next = newHabitBody(draft, habit.id);
  const patch: HabitUpdate = {
    ...(next.memberId === habit.memberId ? {} : { memberId: next.memberId }),
    ...(next.title === habit.title ? {} : { title: next.title }),
    ...(next.emoji === habit.emoji ? {} : { emoji: next.emoji }),
    ...(next.target === habit.target ? {} : { target: next.target }),
    ...(next.period === habit.period ? {} : { period: next.period }),
    ...(next.points === habit.points ? {} : { points: next.points }),
    ...(draft.active === habit.active ? {} : { active: draft.active }),
  };
  return Object.keys(patch).length === 0 ? null : patch;
}
