// rewards.ts: the wire contract of /api/v1/rewards: the household's reward catalog, each reward with its cost, who it's
// for, and any limit on how many are left; adding, changing, and deleting one; and members' savings goals.

import * as z from "zod";
import { avatarEmojiSchema } from "./members";

/** A reward (RWD-3), as every reader sees it. */
export const rewardSchema = z.object({
  id: z.uuid(),
  title: z.string(),
  emoji: z.string().nullable(),
  /** Its picture (PHO-1), and its thumbnail's address, null while Immich doesn't have the photo. */
  photoId: z.uuid().nullable(),
  photoUrl: z.string().nullable(),
  /** In points. */
  cost: z.int().min(1),
  /** How many are left to give; null for no limit. */
  quantityRemaining: z.int().min(0).nullable(),
  /** Off keeps it out of reach without deleting it. */
  active: z.boolean(),
  /** The members it's for, sorted by id; empty for everyone who holds points. */
  memberIds: z.array(z.uuid()),
});

export type Reward = z.infer<typeof rewardSchema>;

/** Response of GET /rewards: every live reward, active or not, cheapest first. */
export const rewardsResponseSchema = z.array(rewardSchema);

/**
 * Whether a list holds each value once.
 *
 * @param values - The list.
 * @returns True when none repeats.
 */
const distinct = (values: readonly unknown[]) => new Set(values).size === values.length;

/** What a reward is made of, as written. */
const rewardFields = {
  title: z.string().trim().min(1).max(100),
  emoji: avatarEmojiSchema.nullable(),
  /** A library photo, which Lantern copies as its own, or the picture it already has; null for none. */
  photoId: z.uuid().nullable(),
  cost: z.int().min(1).max(100_000),
  quantityRemaining: z.int().min(0).max(10_000).nullable(),
  memberIds: z.array(z.uuid()).max(30).refine(distinct, { message: "Each member once." }),
};

/** Body of POST /rewards: the reward, with an optional client-chosen id (UUIDv7); for everyone, without a limit. */
export const newRewardSchema = z.object({
  id: z.uuid().optional(),
  ...rewardFields,
  emoji: rewardFields.emoji.default(null),
  photoId: rewardFields.photoId.default(null),
  quantityRemaining: rewardFields.quantityRemaining.default(null),
  memberIds: rewardFields.memberIds.default([]),
});

export type NewReward = z.infer<typeof newRewardSchema>;
export type NewRewardBody = z.input<typeof newRewardSchema>;

/** Body of PATCH /rewards/:id: any of its fields, and `active` to take it out of reach or bring it back. */
export const rewardUpdateSchema = z
  .object({ ...rewardFields, active: z.boolean() })
  .partial()
  .refine((patch) => Object.keys(patch).length > 0, { message: "Change something." });

export type RewardUpdate = z.infer<typeof rewardUpdateSchema>;

/** Path parameters of /rewards/:id. */
export const rewardParamsSchema = z.object({ id: z.uuid() });

/** A member's savings goal (RWD-5), as a chore column's header shows it: the reward, with what it costs. */
export const savingsGoalSchema = z.object({
  rewardId: z.uuid(),
  title: z.string(),
  emoji: z.string().nullable(),
  photoUrl: z.string().nullable(),
  cost: z.int().min(1),
});

export type SavingsGoal = z.infer<typeof savingsGoalSchema>;

/** Body of PUT /members/:id/goal: the reward to save for, which replaces any goal before it. */
export const savingsGoalBodySchema = z.object({ rewardId: z.uuid() });

export type SavingsGoalBody = z.infer<typeof savingsGoalBodySchema>;
