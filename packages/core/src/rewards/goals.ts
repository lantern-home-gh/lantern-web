// goals.ts: savings goals: the reward a member is saving for, pinned and unpinned, and read for the chore columns'
// headers with what each costs.

import { mediaUrl, type SavingsGoal } from "@app/shared";
import { publishChange } from "../changes/notify";
import type { Db, Tx } from "../db";
import { ConflictError, NotFoundError, ValidationFailedError } from "../errors";
import { getHouseholdSettings } from "../household/household";
import { authorize } from "../permissions";
import type { Principal } from "../principal";

/**
 * Pins a reward as a member's savings goal, in place of any goal before it (RWD-5).
 *
 * @param db - The database client.
 * @param principal - The member themselves, an adult or admin, or a display for the column tapped (`rewards.request`).
 * @param memberId - Whose goal.
 * @param rewardId - The reward to save for.
 * @returns The goal.
 * @throws ForbiddenError; ConflictError `points_off`; NotFoundError for an unknown or deleted reward;
 *   ValidationFailedError `not_eligible` for a reward that isn't for them, or a member who earns no points.
 * Side effects: writes `savings_goal`; publishes a `reward` notice.
 */
export async function setSavingsGoal(
  db: Db,
  principal: Principal,
  memberId: string,
  rewardId: string,
): Promise<SavingsGoal> {
  authorize(principal, "rewards.request", { memberId });
  if (!(await getHouseholdSettings(db)).points) {
    throw new ConflictError("Points are switched off.", "points_off");
  }
  return db.$transaction(async (tx) => {
    const reward = await tx.reward.findUnique({
      where: { id: rewardId },
      include: { members: { select: { memberId: true } }, photo: { select: { thumbKey: true } } },
    });
    if (reward?.deletedAt !== null) throw new NotFoundError("There is no such reward.");
    const member = await tx.member.count({
      where: { id: memberId, active: true, role: { not: "contributor" } },
    });
    const forThem =
      reward.members.length === 0 || reward.members.some((row) => row.memberId === memberId);
    if (member === 0 || !forThem) {
      throw new ValidationFailedError("This reward isn't for them.", "not_eligible");
    }
    await tx.savingsGoal.upsert({
      where: { memberId },
      create: { memberId, rewardId },
      update: { rewardId },
    });
    await publishChange(tx, ["reward"], [rewardId]);
    return {
      rewardId,
      title: reward.title,
      emoji: reward.emoji,
      photoUrl: reward.photo === null ? null : mediaUrl(reward.photo.thumbKey),
      cost: reward.cost,
    };
  });
}

/**
 * Unpins a member's savings goal. Doing it again changes nothing.
 *
 * @param db - The database client.
 * @param principal - The member themselves, an adult or admin, or a display (`rewards.request`).
 * @param memberId - Whose goal.
 * @throws ForbiddenError.
 * Side effects: deletes the `savings_goal` row; publishes a `reward` notice when there was one.
 */
export async function clearSavingsGoal(
  db: Db,
  principal: Principal,
  memberId: string,
): Promise<void> {
  authorize(principal, "rewards.request", { memberId });
  await db.$transaction(async (tx) => {
    const { count } = await tx.savingsGoal.deleteMany({ where: { memberId } });
    if (count > 0) await publishChange(tx, ["reward"], [memberId]);
  });
}

/**
 * The members' savings goals that still stand: the reward live and still for them. A goal whose reward was deleted or
 * changed to be for others since reads as none, so nothing has to clear it.
 *
 * @param db - The database client or a transaction.
 * @param memberIds - Whose goals.
 * @returns Each member's goal, by member id, for those who have one.
 */
export async function savingsGoalsOf(
  db: Db | Tx,
  memberIds: readonly string[],
): Promise<Record<string, SavingsGoal>> {
  const rows = await db.savingsGoal.findMany({
    where: {
      memberId: { in: [...memberIds] },
      reward: { deletedAt: null },
    },
    include: {
      reward: {
        include: { members: { select: { memberId: true } }, photo: { select: { thumbKey: true } } },
      },
    },
  });
  const goals: Record<string, SavingsGoal> = {};
  for (const { memberId, reward } of rows) {
    if (reward.members.length > 0 && !reward.members.some((row) => row.memberId === memberId)) {
      continue;
    }
    goals[memberId] = {
      rewardId: reward.id,
      title: reward.title,
      emoji: reward.emoji,
      photoUrl: reward.photo === null ? null : mediaUrl(reward.photo.thumbKey),
      cost: reward.cost,
    };
  }
  return goals;
}
