// chores.ts: the wire contract of /api/v1/chores: the household's chores, each with its schedule, due times, points,
// and who does it, and adding, changing, and deleting one.

import * as z from "zod";
import { instantSchema, plainDateSchema } from "../temporal";
import { clockTimeSchema } from "./devices";
import { avatarEmojiSchema } from "./members";
import { savingsGoalSchema } from "./rewards";
import { dayRoutineSchema } from "./routines";

/** Whether a chore's assignees take turns (CHR-1). */
export const CHORE_ROTATIONS = ["none", "round_robin"] as const;

/** What becomes of a missed time (CHR-4): owed until done, or let go. */
export const MISSED_POLICIES = ["rollover", "expire"] as const;

/** A chore, as every reader sees it. */
export const choreSchema = z.object({
  id: z.uuid(),
  title: z.string(),
  emoji: z.string().nullable(),
  /** An RRULE without DTSTART, from the chore subset; null for a chore done once. */
  rrule: z.string().nullable(),
  startsOn: plainDateSchema,
  /** "HH:MM" on the household's wall clock, in order; empty for one untimed occurrence a day. */
  dueTimes: z.array(clockTimeSchema),
  points: z.int().min(0),
  requiresApproval: z.boolean(),
  /** Off keeps it in the app, off the wall: a task such as medication. */
  showOnDisplay: z.boolean(),
  rotation: z.enum(CHORE_ROTATIONS),
  /** In rotation order; empty for anyone's. */
  assigneeIds: z.array(z.uuid()),
  missedPolicy: z.enum(MISSED_POLICIES),
  /** Off pauses it: no occurrences until it's on again. */
  active: z.boolean(),
});

export type Chore = z.infer<typeof choreSchema>;

/** Response of GET /chores: the live chores, oldest first. */
export const choresResponseSchema = z.array(choreSchema);

/**
 * Whether a list holds each value once.
 *
 * @param values - The list.
 * @returns True without repeats.
 */
const distinct = (values: readonly unknown[]): boolean => new Set(values).size === values.length;

/** What a chore is made of, as written: the schedule is checked by the server's engine. */
const choreFields = {
  title: z.string().trim().min(1).max(100),
  emoji: avatarEmojiSchema.nullable(),
  rrule: z.string().trim().min(1).max(200).nullable(),
  startsOn: plainDateSchema,
  dueTimes: z.array(clockTimeSchema).max(12).refine(distinct, { message: "Each time once." }),
  points: z.int().min(0).max(1000),
  requiresApproval: z.boolean(),
  showOnDisplay: z.boolean(),
  rotation: z.enum(CHORE_ROTATIONS),
  assigneeIds: z.array(z.uuid()).max(50).refine(distinct, { message: "Each member once." }),
  missedPolicy: z.enum(MISSED_POLICIES),
};

/** Body of POST /chores: the chore, with an optional client-chosen id (UUIDv7) and defaults for the rest. */
export const newChoreSchema = z.object({
  id: z.uuid().optional(),
  title: choreFields.title,
  emoji: choreFields.emoji.default(null),
  rrule: choreFields.rrule,
  startsOn: choreFields.startsOn,
  dueTimes: choreFields.dueTimes.default([]),
  points: choreFields.points.default(0),
  requiresApproval: choreFields.requiresApproval.default(false),
  showOnDisplay: choreFields.showOnDisplay.default(true),
  rotation: choreFields.rotation.default("none"),
  assigneeIds: choreFields.assigneeIds.default([]),
  missedPolicy: choreFields.missedPolicy.default("expire"),
});

export type NewChore = z.infer<typeof newChoreSchema>;
export type NewChoreBody = z.input<typeof newChoreSchema>;

/** Body of PATCH /chores/:id: any of its fields, and `active` to pause or resume it. */
export const choreUpdateSchema = z
  .object({ ...choreFields, active: z.boolean() })
  .partial()
  .refine((patch) => Object.keys(patch).length > 0, { message: "Change something." });

export type ChoreUpdate = z.infer<typeof choreUpdateSchema>;

/** Path parameters of /chores/:id. */
export const choreParamsSchema = z.object({ id: z.uuid() });

/** A completion's state: done, waiting for an adult's approval, approved, or skipped. */
export const COMPLETION_STATUSES = ["done", "pending_approval", "approved", "skipped"] as const;

/** What was done with an occurrence: by whom (#535), how, and when. */
export const choreCompletionSchema = z.object({
  memberId: z.uuid(),
  status: z.enum(COMPLETION_STATUSES),
  completedAt: instantSchema,
});

export type ChoreCompletion = z.infer<typeof choreCompletionSchema>;

/** One of a day's occurrences, as the Chores screen shows it. */
export const choreOccurrenceSchema = z.object({
  choreId: z.uuid(),
  /** What its writes name: its date, with its time for a chore that has them (`2031-03-12T07:30`). */
  key: z.string(),
  title: z.string(),
  emoji: z.string().nullable(),
  date: plainDateSchema,
  /** Its due time, "HH:MM"; null for a chore without due times. */
  time: clockTimeSchema.nullable(),
  points: z.int().min(0),
  requiresApproval: z.boolean(),
  /** Owed from an earlier day by a chore that rolls over (CHR-4). */
  overdue: z.boolean(),
  completion: choreCompletionSchema.nullable(),
});

export type ChoreOccurrenceView = z.infer<typeof choreOccurrenceSchema>;

/** Response of GET /chores/occurrences: a day's chores by member, in the household's order, anyone's, and balances. */
export const choreDaySchema = z.object({
  date: plainDateSchema,
  /** Each member who does chores, with theirs: owed ones first, then the day's by time. */
  columns: z.array(
    z.object({
      memberId: z.uuid(),
      occurrences: z.array(choreOccurrenceSchema),
      /** Their routines on the day (CHR-5), with its run; none in a day cached before routines. */
      routines: z.array(dayRoutineSchema).default([]),
    }),
  ),
  /** Anyone's chores, done by whoever the completion names. */
  anyone: z.array(choreOccurrenceSchema),
  /** Each column's member's points balance, for its header. */
  balances: z.record(z.string(), z.int()),
  /** Each column's member's savings goal, for those who have one (RWD-5); none in a day cached before goals. */
  goals: z.record(z.string(), savingsGoalSchema).default({}),
});

export type ChoreDay = z.infer<typeof choreDaySchema>;

/** Query of GET /chores/occurrences: the day; today, by the household's clock, without one. */
export const choreDayQuerySchema = z.object({ date: plainDateSchema.optional() });

export type ChoreDayQuery = z.infer<typeof choreDayQuerySchema>;

/** Query of GET /chores/history: the span, its first and last days, up to 31 of them. */
export const choreHistoryQuerySchema = z.object({ start: plainDateSchema, end: plainDateSchema });

export type ChoreHistoryQuery = z.infer<typeof choreHistoryQuerySchema>;

/** Response of GET /chores/history (CHR-6): each member's chores over the span, as the History page shows them. */
export const choreHistorySchema = z.object({
  start: plainDateSchema,
  end: plainDateSchema,
  members: z.array(
    z.object({
      memberId: z.uuid(),
      /** Their own chores due on the span's days up to today, and how many of those they did. */
      due: z.int(),
      done: z.int(),
      /** Anyone's chores they did. */
      anyone: z.int(),
      /** What chores and routines earned them in the span, undos taken off. */
      points: z.int(),
      days: z.array(z.object({ date: plainDateSchema, due: z.int(), done: z.int() })),
      /** Their chores not done on a day before today, newest first, up to 50. */
      missed: z.array(
        z.object({
          choreId: z.uuid(),
          title: z.string(),
          emoji: z.string().nullable(),
          date: plainDateSchema,
          time: clockTimeSchema.nullable(),
        }),
      ),
    }),
  ),
});

export type ChoreHistory = z.infer<typeof choreHistorySchema>;

/** Path parameters of /chores/:id/occurrences/:occurrence/complete and /undo: the occurrence by its key. */
export const occurrenceParamsSchema = z.object({ id: z.uuid(), occurrence: z.string().max(16) });

/** Body of /complete and /undo: who did it, where that isn't implied by the chore or the caller. */
export const occurrenceWriteSchema = z.object({ memberId: z.uuid().optional() });

export type OccurrenceWrite = z.infer<typeof occurrenceWriteSchema>;

/** A completion waiting for an adult's approval (CHR-1), as the Chores screen's queue lists it. */
export const choreApprovalSchema = z.object({
  choreId: z.uuid(),
  /** The occurrence's key, as /approve and /undo take it. */
  key: z.string(),
  title: z.string(),
  emoji: z.string().nullable(),
  date: plainDateSchema,
  time: clockTimeSchema.nullable(),
  points: z.int().min(0),
  /** Who did it. */
  memberId: z.uuid(),
  completedAt: instantSchema,
});

export type ChoreApproval = z.infer<typeof choreApprovalSchema>;

/** Response of GET /chores/approvals: oldest first. */
export const choreApprovalsSchema = z.array(choreApprovalSchema);

/** What /complete, /undo, and /approve answer: the occurrence's completion now, or none. */
export const choreCompletionResultSchema = z.object({
  completion: choreCompletionSchema.nullable(),
});

export type ChoreCompletionResult = z.infer<typeof choreCompletionResultSchema>;
