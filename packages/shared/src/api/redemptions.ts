// redemptions.ts: the wire contract of reward requests: a member asking for a reward, adults approving,
// denying, and handing it over, and the requests as they stand.

import * as z from "zod";
import { instantSchema } from "../temporal";

/** Where a request stands. */
export const REDEMPTION_STATUSES = ["requested", "approved", "denied", "fulfilled"] as const;

export type RedemptionStatus = (typeof REDEMPTION_STATUSES)[number];

/** A request for a reward, with the reward as it is now (deleted ones too), so the screens can show what was asked for. */
export const redemptionSchema = z.object({
  id: z.uuid(),
  rewardId: z.uuid(),
  reward: z.object({
    title: z.string(),
    emoji: z.string().nullable(),
    photoUrl: z.string().nullable(),
  }),
  memberId: z.uuid(),
  status: z.enum(REDEMPTION_STATUSES),
  /** The reward's cost when it was asked for, which an approval spends. */
  cost: z.int().min(1),
  requestedAt: instantSchema,
  /** The adult who approved or denied it. */
  decidedByMemberId: z.uuid().nullable(),
  decidedAt: instantSchema.nullable(),
  fulfilledAt: instantSchema.nullable(),
});

export type Redemption = z.infer<typeof redemptionSchema>;

/** Response of GET /redemptions: newest first. */
export const redemptionsResponseSchema = z.array(redemptionSchema);

/** Query of GET /redemptions: one status, or every one. */
export const redemptionsQuerySchema = z.object({ status: z.enum(REDEMPTION_STATUSES).optional() });

export type RedemptionsQuery = z.infer<typeof redemptionsQuerySchema>;

/** Body of POST /rewards/:id/redemptions: who asks, with an optional client-chosen id (UUIDv7). */
export const newRedemptionSchema = z.object({
  id: z.uuid().optional(),
  memberId: z.uuid(),
});

export type NewRedemption = z.infer<typeof newRedemptionSchema>;

/** Path parameters of /redemptions/:id and its actions. */
export const redemptionParamsSchema = z.object({ id: z.uuid() });
