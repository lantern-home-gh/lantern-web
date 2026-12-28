// reward-draft.ts: a reward as its form holds it while it's being written: a new one's starting values, a stored one
// read in, what has to be right before it can be saved, and the API's bodies for saving it.

import type { NewReward, Reward, RewardUpdate } from "@app/shared";

/** The most a reward costs, and the most of one there can be, as the API allows. */
export const MAX_COST = 100_000;
export const MAX_QUANTITY = 10_000;

/** A reward being written. Numbers are kept as typed, so a field can be cleared while it's being changed. */
export interface RewardDraft {
  readonly title: string;
  readonly emoji: string | null;
  /** Its picture (PHO-1), kept through an edit; null for none. */
  readonly photoId: string | null;
  /** The picture's thumbnail, for the form to show; never sent. */
  readonly photoUrl: string | null;
  /** In stars, as typed. */
  readonly cost: string;
  /** Who it's for; none for everyone who earns points. */
  readonly memberIds: readonly string[];
  /** Whether there's a limit on how many. */
  readonly limited: boolean;
  /** How many are left, as typed, while limited. */
  readonly quantity: string;
  /** Whether it can be asked for; off keeps it out of reach. */
  readonly active: boolean;
}

/** A field the check before saving found wrong. */
export type RewardDraftError = "title" | "cost" | "quantity";

/**
 * A new reward's draft: for everyone, 10 stars, no limit.
 *
 * @returns The draft.
 */
export function emptyRewardDraft(): RewardDraft {
  return {
    title: "",
    emoji: null,
    photoId: null,
    photoUrl: null,
    cost: "10",
    memberIds: [],
    limited: false,
    quantity: "1",
    active: true,
  };
}

/**
 * A stored reward, read into a draft.
 *
 * @param reward - The reward.
 * @returns Its draft.
 */
export function rewardDraftOf(reward: Reward): RewardDraft {
  return {
    title: reward.title,
    emoji: reward.emoji,
    photoId: reward.photoId,
    photoUrl: reward.photoUrl,
    cost: String(reward.cost),
    memberIds: reward.memberIds,
    limited: reward.quantityRemaining !== null,
    quantity: String(reward.quantityRemaining ?? 1),
    active: reward.active,
  };
}

/**
 * A whole number typed into a field, within its bounds.
 *
 * @param text - What was typed.
 * @param min - The least allowed.
 * @param max - The most allowed.
 * @returns The number, or null when it isn't one or is out of bounds.
 */
function wholeNumber(text: string, min: number, max: number): number | null {
  if (!/^\d+$/u.test(text.trim())) return null;
  const value = Number(text.trim());
  return value >= min && value <= max ? value : null;
}

/**
 * What has to be put right before saving: a title, a cost of at least one star, and, with a limit, a count.
 *
 * @param draft - The draft.
 * @returns The first field that's wrong, or null.
 */
export function rewardDraftError(draft: RewardDraft): RewardDraftError | null {
  if (draft.title.trim() === "") return "title";
  if (wholeNumber(draft.cost, 1, MAX_COST) === null) return "cost";
  if (draft.limited && wholeNumber(draft.quantity, 0, MAX_QUANTITY) === null) return "quantity";
  return null;
}

/**
 * The fields a draft saves, read from what was typed. Call it only once {@link rewardDraftError} finds nothing.
 *
 * @param draft - A draft without errors.
 * @returns The reward's fields.
 */
function fieldsOf(draft: RewardDraft) {
  return {
    title: draft.title.trim(),
    emoji: draft.emoji,
    photoId: draft.photoId,
    cost: wholeNumber(draft.cost, 1, MAX_COST) ?? 1,
    quantityRemaining: draft.limited ? (wholeNumber(draft.quantity, 0, MAX_QUANTITY) ?? 0) : null,
    memberIds: [...draft.memberIds],
  };
}

/**
 * The body that adds a reward.
 *
 * @param draft - A draft without errors.
 * @param id - The id minted for it, so a save tried again makes one reward.
 * @returns The body.
 */
export function newRewardBody(draft: RewardDraft, id: string): NewReward {
  return { id, ...fieldsOf(draft) };
}

/**
 * The body that changes a stored reward: only the fields that differ from it.
 *
 * @param reward - The reward as the editor opened it, not as it is now, so a field changed elsewhere since isn't
 *   sent back.
 * @param draft - A draft without errors.
 * @returns The change, or null when nothing changed.
 */
export function rewardUpdateOf(reward: Reward, draft: RewardDraft): RewardUpdate | null {
  const fields = fieldsOf(draft);
  const sameMembers = [...fields.memberIds].sort().join() === [...reward.memberIds].sort().join();
  const patch: RewardUpdate = {
    ...(fields.title === reward.title ? {} : { title: fields.title }),
    ...(fields.emoji === reward.emoji ? {} : { emoji: fields.emoji }),
    ...(fields.photoId === reward.photoId ? {} : { photoId: fields.photoId }),
    ...(fields.cost === reward.cost ? {} : { cost: fields.cost }),
    ...(fields.quantityRemaining === reward.quantityRemaining
      ? {}
      : { quantityRemaining: fields.quantityRemaining }),
    ...(sameMembers ? {} : { memberIds: fields.memberIds }),
    ...(draft.active === reward.active ? {} : { active: draft.active }),
  };
  return Object.keys(patch).length === 0 ? null : patch;
}
