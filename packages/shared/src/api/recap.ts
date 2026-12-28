// recap.ts: the wire contract of GET /api/v1/recap: a week's recap for each member who does chores: stars earned and
// spent, chores done, routines finished, and their habits' streaks.

import * as z from "zod";
import { plainDateSchema } from "../temporal";
import { HABIT_PERIODS } from "./habits";

/** One member's week (RWD-7). */
export const memberRecapSchema = z.object({
  memberId: z.uuid(),
  /** Stars the week's entries brought, undos and penalties taken off, spending left out. */
  earned: z.int(),
  /** Stars spent on rewards in the week. */
  spent: z.int().min(0),
  /** Their own chores due on the week's days up to today, and how many of those they did. */
  choresDue: z.int().min(0),
  choresDone: z.int().min(0),
  /** Anyone's chores they did. */
  anyone: z.int().min(0),
  /** Their routines finished in the week. */
  routinesFinished: z.int().min(0),
  /** Their active habits, each with its streak at the week's end (or today, for this week). */
  habits: z.array(
    z.object({
      habitId: z.uuid(),
      title: z.string(),
      emoji: z.string().nullable(),
      period: z.enum(HABIT_PERIODS),
      streak: z.object({ current: z.int().min(0), longest: z.int().min(0) }),
    }),
  ),
});

export type MemberRecap = z.infer<typeof memberRecapSchema>;

/** Response of GET /recap: the week, cut by the household's week start, and each member's. */
export const recapSchema = z.object({
  start: plainDateSchema,
  end: plainDateSchema,
  members: z.array(memberRecapSchema),
});

export type Recap = z.infer<typeof recapSchema>;

/** Query of GET /recap: any day in the week wanted; this week without one. */
export const recapQuerySchema = z.object({ week: plainDateSchema.optional() });

export type RecapQuery = z.infer<typeof recapQuerySchema>;
