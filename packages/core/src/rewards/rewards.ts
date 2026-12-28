// rewards.ts: the household's reward catalog: listing it, and an adult's adding, changing, and deleting a reward.
// Asking for one and approving it are redemptions (#727).

import { mediaUrl, nowInstant, type NewReward, type Reward, type RewardUpdate } from "@app/shared";
import { recordAudit } from "../audit";
import { publishChange } from "../changes/notify";
import type { Db, Tx } from "../db";
import { fromInstant } from "../db/dates";
import { ConflictError, NotFoundError, ValidationFailedError } from "../errors";
import { authorize } from "../permissions";
import { pictureFor } from "../photos/pictures";
import type { Principal } from "../principal";

/** What every reward read takes with it: who it's for, and its picture's thumbnail. */
const REWARD_INCLUDE = {
  members: { select: { memberId: true } },
  photo: { select: { thumbKey: true } },
} as const;

/** A reward row as {@link REWARD_INCLUDE} reads it. */
interface RewardRow {
  readonly id: string;
  readonly title: string;
  readonly emoji: string | null;
  readonly photoId: string | null;
  readonly photo: { readonly thumbKey: string } | null;
  readonly cost: number;
  readonly quantityRemaining: number | null;
  readonly active: boolean;
  readonly members: readonly { readonly memberId: string }[];
}

/**
 * A reward row on the wire.
 *
 * @param row - The row, read with {@link REWARD_INCLUDE}.
 * @returns The reward.
 */
function toReward(row: RewardRow): Reward {
  return {
    id: row.id,
    title: row.title,
    emoji: row.emoji,
    photoId: row.photoId,
    photoUrl: row.photo === null ? null : mediaUrl(row.photo.thumbKey),
    cost: row.cost,
    quantityRemaining: row.quantityRemaining,
    active: row.active,
    memberIds: row.members.map((member) => member.memberId).sort(),
  };
}

/**
 * Checks a reward's members hold points: active members other than the contributor, who earns none (MEM-1).
 *
 * @param tx - The transaction.
 * @param memberIds - The members named.
 * @throws ValidationFailedError (`unknown_member`) when any isn't.
 */
async function checkMembers(tx: Tx, memberIds: readonly string[]): Promise<void> {
  if (memberIds.length === 0) return;
  const found = await tx.member.count({
    where: { id: { in: [...memberIds] }, active: true, role: { not: "contributor" } },
  });
  if (found !== memberIds.length) {
    throw new ValidationFailedError("A reward is for members who earn points.", "unknown_member");
  }
}

/**
 * A reward's picture as Lantern's own copy (`pictureFor`), made before the write's transaction, since files can't roll
 * back; a copy the write then doesn't keep is purged after a day.
 *
 * @param db - The database client.
 * @param photoId - The picture as written: a library photo, a picture, or null.
 * @returns The picture's id, or null, or undefined when the write leaves it as it is.
 * @throws ValidationFailedError `unknown_photo` for one that isn't a ready library photo or a picture.
 */
async function pictureOf(
  db: Db,
  photoId: string | null | undefined,
): Promise<string | null | undefined> {
  return photoId === null || photoId === undefined ? photoId : pictureFor(db, photoId);
}

/**
 * The household's rewards, cheapest first, those taken out of reach too, so the editor can bring one back.
 *
 * @param db - The database client.
 * @param principal - Anyone in the household, or a display (`records.read`: not the contributor).
 * @returns The live rewards.
 * @throws ForbiddenError for the contributor or a login without a member.
 */
export async function listRewards(db: Db, principal: Principal): Promise<Reward[]> {
  authorize(principal, "records.read");
  const rows = await db.reward.findMany({
    where: { deletedAt: null },
    include: REWARD_INCLUDE,
    orderBy: [{ cost: "asc" }, { title: "asc" }, { id: "asc" }],
  });
  return rows.map(toReward);
}

/**
 * Adds a reward (RWD-3).
 *
 * @param db - The database client.
 * @param principal - An adult or admin, or a display with an adult's PIN (`activities.write`).
 * @param input - The reward.
 * @returns The reward as saved.
 * @throws ForbiddenError; ConflictError (`exists`) for an id already used; ValidationFailedError (`unknown_member`)
 *   for a member who doesn't earn points, (`unknown_photo`) for a picture that isn't one.
 * Side effects: writes `reward`, `reward_member`, and `audit_log`, and a picture's files; publishes a `reward` notice.
 */
export async function createReward(
  db: Db,
  principal: Principal,
  input: NewReward,
): Promise<Reward> {
  authorize(principal, "activities.write");
  const photoId = await pictureOf(db, input.photoId);
  return db.$transaction(async (tx) => {
    if (input.id !== undefined && (await tx.reward.count({ where: { id: input.id } })) > 0) {
      throw new ConflictError("A reward with this id already exists.", "exists");
    }
    await checkMembers(tx, input.memberIds);
    const row = await tx.reward.create({
      data: {
        ...(input.id === undefined ? {} : { id: input.id }),
        title: input.title,
        emoji: input.emoji,
        photoId,
        cost: input.cost,
        quantityRemaining: input.quantityRemaining,
        members: { create: input.memberIds.map((memberId) => ({ memberId })) },
      },
      include: REWARD_INCLUDE,
    });
    await recordAudit(tx, {
      principal,
      action: "reward.create",
      entity: "reward",
      entityId: row.id,
      diff: { title: row.title, cost: row.cost },
    });
    await publishChange(tx, ["reward"], [row.id]);
    return toReward(row);
  });
}

/**
 * Changes a reward, takes it out of reach, or brings it back. `memberIds`, when sent, is the whole set.
 *
 * @param db - The database client.
 * @param principal - An adult or admin, or a display with an adult's PIN (`activities.write`).
 * @param id - The reward.
 * @param patch - What changes.
 * @returns The reward afterwards.
 * @throws ForbiddenError; NotFoundError for an unknown or deleted reward; ValidationFailedError as for a new one.
 * Side effects: writes `reward`, `reward_member`, and `audit_log`, and a picture's files; publishes a `reward` notice.
 */
export async function updateReward(
  db: Db,
  principal: Principal,
  id: string,
  patch: RewardUpdate,
): Promise<Reward> {
  authorize(principal, "activities.write");
  const photoId = await pictureOf(db, patch.photoId);
  return db.$transaction(async (tx) => {
    const row = await tx.reward.findUnique({ where: { id }, select: { deletedAt: true } });
    if (row?.deletedAt !== null) throw new NotFoundError("There is no such reward.");
    if (patch.memberIds !== undefined) {
      await checkMembers(tx, patch.memberIds);
      await tx.rewardMember.deleteMany({ where: { rewardId: id } });
    }
    const updated = await tx.reward.update({
      where: { id },
      data: {
        title: patch.title,
        emoji: patch.emoji,
        photoId,
        cost: patch.cost,
        quantityRemaining: patch.quantityRemaining,
        active: patch.active,
        members:
          patch.memberIds === undefined
            ? undefined
            : { create: patch.memberIds.map((memberId) => ({ memberId })) },
      },
      include: REWARD_INCLUDE,
    });
    await recordAudit(tx, {
      principal,
      action: "reward.update",
      entity: "reward",
      entityId: id,
      diff: patch,
    });
    await publishChange(tx, ["reward"], [id]);
    return toReward(updated);
  });
}

/**
 * Deletes a reward, softly: the redemptions that name it keep it for the history.
 *
 * @param db - The database client.
 * @param principal - Whoever may delete records (`records.delete`).
 * @param id - The reward.
 * @throws ForbiddenError; NotFoundError for an unknown or already deleted reward.
 * Side effects: writes `reward` and `audit_log`; publishes a `reward` notice.
 */
export async function deleteReward(db: Db, principal: Principal, id: string): Promise<void> {
  authorize(principal, "records.delete");
  await db.$transaction(async (tx) => {
    const row = await tx.reward.findUnique({
      where: { id },
      select: { deletedAt: true, title: true },
    });
    if (row?.deletedAt !== null) throw new NotFoundError("There is no such reward.");
    await tx.reward.update({ where: { id }, data: { deletedAt: fromInstant(nowInstant()) } });
    await recordAudit(tx, {
      principal,
      action: "reward.delete",
      entity: "reward",
      entityId: id,
      diff: { title: row.title },
    });
    await publishChange(tx, ["reward"], [id]);
  });
}
