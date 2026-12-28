// points.ts: the wire contract of the points ledger: a member's balance and recent entries, and an adult's bonus or
// penalty.

import * as z from "zod";
import { instantSchema } from "../temporal";

/** Why points changed. */
export const POINT_REASONS = [
  "chore",
  "routine",
  "habit",
  "todo",
  "bonus",
  "penalty",
  "redemption",
  "reversal",
  "adjustment",
] as const;

/** A change to a member's points. */
export const pointEntrySchema = z.object({
  id: z.uuid(),
  memberId: z.uuid(),
  /** Negative for a penalty, a redemption, or a reversal. */
  delta: z.int(),
  reason: z.enum(POINT_REASONS),
  refType: z.string().nullable(),
  refId: z.string().nullable(),
  note: z.string().nullable(),
  createdAt: instantSchema,
});

export type PointEntry = z.infer<typeof pointEntrySchema>;

/** Response of GET /members/:id/balance: the sum of the member's entries, which may be below zero. */
export const balanceSchema = z.object({ memberId: z.uuid(), balance: z.int() });

export type Balance = z.infer<typeof balanceSchema>;

/** Query of GET /members/:id/ledger: a page of entries, newest first, from before an entry already shown. */
export const ledgerQuerySchema = z.object({
  before: z.uuid().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export type LedgerQuery = z.infer<typeof ledgerQuerySchema>;

/** Response of GET /members/:id/ledger: the page, and the id to ask before for the next one (null at the start). */
export const ledgerResponseSchema = z.object({
  entries: z.array(pointEntrySchema),
  nextBefore: z.uuid().nullable(),
});

export type LedgerResponse = z.infer<typeof ledgerResponseSchema>;

/** Body of POST /points/adjustments: an adult's bonus (above zero) or penalty (below), with a note. */
export const pointsAdjustmentSchema = z.object({
  memberId: z.uuid(),
  delta: z
    .int()
    .min(-1000)
    .max(1000)
    .refine((delta) => delta !== 0, { message: "A bonus or a penalty is never zero." }),
  note: z.string().trim().min(1).max(200),
});

export type PointsAdjustment = z.infer<typeof pointsAdjustmentSchema>;
