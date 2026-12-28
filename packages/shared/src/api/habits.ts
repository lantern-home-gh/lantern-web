// habits.ts: the wire contract of /api/v1/habits: a member's habits, each with its target, period, and points, where it
// stands this period and its streak; adding, changing, deleting one, and logging a day's count.

import * as z from "zod";
import { plainDateSchema } from "../temporal";
import { avatarEmojiSchema } from "./members";

/** How often a habit's target comes round. */
export const HABIT_PERIODS = ["day", "week"] as const;

/** A habit (RWD-6), as every reader sees it, worked out for the household's today. */
export const habitSchema = z.object({
  id: z.uuid(),
  memberId: z.uuid(),
  title: z.string(),
  emoji: z.string().nullable(),
  /** The count that meets a period. */
  target: z.int().min(1),
  period: z.enum(HABIT_PERIODS),
  /** Earned for each count logged. */
  points: z.int().min(0),
  /** Off pauses it. */
  active: z.boolean(),
  /** Today's own count, which a log replaces. */
  todayCount: z.int().min(0),
  /** The count this period, against the target. */
  progress: z.object({ count: z.int().min(0), target: z.int().min(1), met: z.boolean() }),
  /** The met periods in a row up to now, and the most ever. */
  streak: z.object({ current: z.int().min(0), longest: z.int().min(0) }),
  /**
   * The days logged since `recentSince`, oldest first: every day that can still be logged and the rest of its period,
   * so a screen can show any of them, and that period's progress, from the habit alone.
   */
  recent: z.array(z.object({ date: plainDateSchema, count: z.int().min(0) })),
});

export type Habit = z.infer<typeof habitSchema>;

/** Response of GET /habits: every live habit, paused ones too, oldest first. */
export const habitsResponseSchema = z.array(habitSchema);

/** What a habit is made of, as written. */
const habitFields = {
  memberId: z.uuid(),
  title: z.string().trim().min(1).max(100),
  emoji: avatarEmojiSchema.nullable(),
  target: z.int().min(1).max(100),
  period: z.enum(HABIT_PERIODS),
  points: z.int().min(0).max(1000),
};

/** Body of POST /habits: the habit, with an optional client-chosen id (UUIDv7); no emoji and no points by default. */
export const newHabitSchema = z.object({
  id: z.uuid().optional(),
  ...habitFields,
  emoji: habitFields.emoji.default(null),
  points: habitFields.points.default(0),
});

export type NewHabit = z.infer<typeof newHabitSchema>;
export type NewHabitBody = z.input<typeof newHabitSchema>;

/** Body of PATCH /habits/:id: any of its fields, and `active` to pause or resume it. */
export const habitUpdateSchema = z
  .object({ ...habitFields, active: z.boolean() })
  .partial()
  .refine((patch) => Object.keys(patch).length > 0, { message: "Change something." });

export type HabitUpdate = z.infer<typeof habitUpdateSchema>;

/** Path parameters of /habits/:id. */
export const habitParamsSchema = z.object({ id: z.uuid() });

/** Path parameters of /habits/:id/logs/:date: the habit and the day, `YYYY-MM-DD`, read by the server. */
export const habitLogParamsSchema = z.object({ id: z.uuid(), date: z.string().max(10) });

/** Body of PUT /habits/:id/logs/:date: the day's count, as a state, never an increment. */
export const habitLogBodySchema = z.object({ count: z.int().min(0).max(100) });

export type HabitLogBody = z.infer<typeof habitLogBodySchema>;
