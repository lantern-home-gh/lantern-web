// routines.ts: the wire contract of /api/v1/routines: a member's routines, each with its window, days, points, and
// steps in order, adding, changing, and deleting one, and a day's run of one.

import * as z from "zod";
import { instantSchema, plainDateSchema } from "../temporal";
import { clockTimeSchema } from "./devices";
import { avatarEmojiSchema } from "./members";

/** Every day of the week, as Temporal numbers them (Monday is 1). */
export const EVERY_DAY = [1, 2, 3, 4, 5, 6, 7] as const;

/** One of a routine's steps. */
export const routineStepSchema = z.object({
  id: z.uuid(),
  title: z.string(),
  emoji: z.string().nullable(),
  /**
   * Its picture (PHO-1): Lantern's copy of a library photo, kept as its own, and its thumbnail's address. Missing from
   * answers stored before pictures, which read as none.
   */
  photoId: z.uuid().nullable().optional(),
  photoUrl: z.string().nullable().optional(),
});

export type RoutineStep = z.infer<typeof routineStepSchema>;

/** A routine (CHR-5), as every reader sees it. */
export const routineSchema = z.object({
  id: z.uuid(),
  memberId: z.uuid(),
  name: z.string(),
  /** "HH:MM" on the household's wall clock; the end is after the start, the same day. */
  windowStart: clockTimeSchema,
  windowEnd: clockTimeSchema,
  /** The days it's on, as Temporal's weekdays (Monday is 1), in order. */
  days: z.array(z.int().min(1).max(7)),
  /** Earned once every step of a day's run is done. */
  points: z.int().min(0),
  /** Off pauses it. */
  active: z.boolean(),
  steps: z.array(routineStepSchema),
});

export type Routine = z.infer<typeof routineSchema>;

/** Response of GET /routines: every live routine, oldest first. */
export const routinesResponseSchema = z.array(routineSchema);

/** A step as written: a stored step keeps its id, so the day's runs still know it. */
const stepInputSchema = z.object({
  id: z.uuid().optional(),
  title: z.string().trim().min(1).max(100),
  emoji: avatarEmojiSchema.nullable().default(null),
  /**
   * Its picture: a library photo, which Lantern copies as its own, or the picture it already has; null or left out for
   * none (PHO-1).
   */
  photoId: z.uuid().nullable().default(null),
});

/**
 * Whether a list holds each value once.
 *
 * @param values - The list.
 * @returns True when none repeats.
 */
const distinct = (values: readonly unknown[]) => new Set(values).size === values.length;

/** What a routine is made of, as written. */
const routineFields = {
  memberId: z.uuid(),
  name: z.string().trim().min(1).max(100),
  windowStart: clockTimeSchema,
  windowEnd: clockTimeSchema,
  days: z
    .array(z.int().min(1).max(7))
    .min(1)
    .max(7)
    .refine(distinct, { message: "Each day once." }),
  points: z.int().min(0).max(1000),
  steps: z.array(stepInputSchema).min(1).max(30),
};

/** Body of POST /routines: the routine, with an optional client-chosen id (UUIDv7); every day and no points by default. */
export const newRoutineSchema = z
  .object({
    id: z.uuid().optional(),
    ...routineFields,
    days: routineFields.days.default([...EVERY_DAY]),
    points: routineFields.points.default(0),
  })
  .refine((routine) => routine.windowStart < routine.windowEnd, {
    message: "The window ends after it starts.",
    path: ["windowEnd"],
  });

export type NewRoutine = z.infer<typeof newRoutineSchema>;
export type NewRoutineBody = z.input<typeof newRoutineSchema>;

/**
 * Body of PATCH /routines/:id: any of its fields, and `active` to pause or resume it. Steps, when sent, are the whole
 * list in order.
 */
export const routineUpdateSchema = z
  .object({ ...routineFields, active: z.boolean() })
  .partial()
  .refine((patch) => Object.keys(patch).length > 0, { message: "Change something." });

export type RoutineUpdate = z.infer<typeof routineUpdateSchema>;

/** A day's run of a routine (CHR-5), as a step's write answers it. */
export const routineRunSchema = z.object({
  routineId: z.uuid(),
  date: plainDateSchema,
  /** The steps done, in the routine's order. */
  completedStepIds: z.array(z.uuid()),
  /** When the last step was done; null while any is left. */
  completedAt: instantSchema.nullable(),
});

export type RoutineRun = z.infer<typeof routineRunSchema>;

/** Path parameters of /routines/:id/runs/:date/steps/:stepId. */
export const routineStepParamsSchema = z.object({
  id: z.uuid(),
  date: z.string().max(10),
  stepId: z.uuid(),
});

/** Body of /routines/:id/runs/:date/steps/:stepId: the step's state, done or not, never a toggle. */
export const routineStepWriteSchema = z.object({ done: z.boolean() });

export type RoutineStepWrite = z.infer<typeof routineStepWriteSchema>;

/** A routine in a day's column (CHR-5), as its card and step mode show it: its steps, and the day's run of them. */
export const dayRoutineSchema = z.object({
  routineId: z.uuid(),
  name: z.string(),
  windowStart: clockTimeSchema,
  windowEnd: clockTimeSchema,
  points: z.int().min(0),
  steps: z.array(routineStepSchema),
  completedStepIds: z.array(z.uuid()),
  completedAt: instantSchema.nullable(),
});

export type DayRoutine = z.infer<typeof dayRoutineSchema>;
