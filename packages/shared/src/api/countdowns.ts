// countdowns.ts: countdowns on the wire: days to a date, to an event's next occurrence, or to a member's next birthday,
// with an emoji, for the header chip, the Today panel, and the app.

import * as z from "zod";
import { Temporal, plainDateSchema } from "../temporal";
import { avatarEmojiSchema } from "./members";

/** What a countdown counts to: a day, an event (its next occurrence, moving with it), or a member's next birthday. */
export const countdownTargetSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("date"), date: plainDateSchema }),
  z.object({ kind: z.literal("event"), eventId: z.uuid() }),
  z.object({ kind: z.literal("birthday"), memberId: z.uuid() }),
]);

export type CountdownTarget = z.infer<typeof countdownTargetSchema>;

/** A countdown that is still to come. */
export const countdownSchema = z.object({
  id: z.uuid(),
  title: z.string(),
  emoji: z.string().nullable(),
  target: countdownTargetSchema,
  /** Whether displays show it in their header and Today panel; the app shows every countdown. */
  showOnDisplay: z.boolean(),
  memberIds: z.array(z.uuid()),
  /** The day it counts to, in the household's calendar: the date, the event's next day, or the next birthday. */
  nextDate: plainDateSchema,
});

export type Countdown = z.infer<typeof countdownSchema>;

export const countdownsResponseSchema = z.array(countdownSchema);

const titleSchema = z.string().trim().min(1).max(80);

/** Body of POST /countdowns. */
export const newCountdownSchema = z.object({
  title: titleSchema,
  emoji: avatarEmojiSchema.nullable().default(null),
  target: countdownTargetSchema,
  showOnDisplay: z.boolean().default(true),
  memberIds: z.array(z.uuid()).max(50).default([]),
});

export type NewCountdown = z.infer<typeof newCountdownSchema>;
export type NewCountdownBody = z.input<typeof newCountdownSchema>;

/** Body of PATCH /countdowns/:id. */
export const countdownUpdateSchema = z
  .object({
    title: titleSchema,
    emoji: avatarEmojiSchema.nullable(),
    target: countdownTargetSchema,
    showOnDisplay: z.boolean(),
    memberIds: z.array(z.uuid()).max(50),
  })
  .partial();

export type CountdownUpdate = z.infer<typeof countdownUpdateSchema>;
export type CountdownUpdateBody = z.input<typeof countdownUpdateSchema>;

export const countdownParamsSchema = z.object({ id: z.uuid() });

/**
 * Whole days from today to a countdown's day: 0 on the day itself. Both are calendar dates in the household's zone, so
 * clock changes don't shift the count.
 *
 * @param today - Today, in the household's zone.
 * @param date - The countdown's next date.
 * @returns The days left, never negative.
 */
export function daysUntil(today: Temporal.PlainDate, date: Temporal.PlainDate): number {
  return Math.max(0, today.until(date, { largestUnit: "days" }).days);
}
