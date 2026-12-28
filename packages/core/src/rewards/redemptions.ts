// redemptions.ts: members asking for rewards, and adults' answers: approving spends the points in the same
// transaction, under row locks, so no balance goes below zero for a reward, however many approvals run at once.

// Lock order, everywhere here: the redemption, then the reward, then the member. Asking takes the reward and then the
// member; approving takes all three, the member last through appendPoints. Chore completions lock their chore and
// then the member (before the completion's insert, #1349), and nothing locks a member before a reward, so no two writes wait on each other in a circle.

import { mediaUrl, nowInstant, type NewRedemption, type Redemption } from "@app/shared";
import { recordAudit } from "../audit";
import { publishChange } from "../changes/notify";
import type { Db, Tx } from "../db";
import { fromInstant, toInstant } from "../db/dates";
import { ConflictError, NotFoundError, ValidationFailedError } from "../errors";
import { getHouseholdSettings } from "../household/household";
import { authorize } from "../permissions";
import { appendPoints } from "../points/ledger";
import { actingMemberId, describePrincipal, type Principal } from "../principal";

/** What every redemption read takes with it: the reward as it is now. */
const REDEMPTION_INCLUDE = {
  reward: { select: { title: true, emoji: true, photo: { select: { thumbKey: true } } } },
} as const;

/** A redemption row as {@link REDEMPTION_INCLUDE} reads it. */
interface RedemptionRow {
  readonly id: string;
  readonly rewardId: string;
  readonly memberId: string;
  readonly status: Redemption["status"];
  readonly cost: number;
  readonly decidedByMemberId: string | null;
  readonly decidedAt: Date | null;
  readonly fulfilledAt: Date | null;
  readonly createdAt: Date;
  readonly reward: {
    readonly title: string;
    readonly emoji: string | null;
    readonly photo: { readonly thumbKey: string } | null;
  };
}

/**
 * A redemption row on the wire.
 *
 * @param row - The row, read with {@link REDEMPTION_INCLUDE}.
 * @returns The redemption.
 */
function toRedemption(row: RedemptionRow): Redemption {
  return {
    id: row.id,
    rewardId: row.rewardId,
    reward: {
      title: row.reward.title,
      emoji: row.reward.emoji,
      photoUrl: row.reward.photo === null ? null : mediaUrl(row.reward.photo.thumbKey),
    },
    memberId: row.memberId,
    status: row.status,
    cost: row.cost,
    requestedAt: toInstant(row.createdAt),
    decidedByMemberId: row.decidedByMemberId,
    decidedAt: row.decidedAt === null ? null : toInstant(row.decidedAt),
    fulfilledAt: row.fulfilledAt === null ? null : toInstant(row.fulfilledAt),
  };
}

/**
 * Refuses while the household has points switched off (RWD-8): nothing can be asked for or spent.
 *
 * @param db - The database client.
 * @throws ConflictError (`points_off`).
 */
async function requirePointsOn(db: Db): Promise<void> {
  if (!(await getHouseholdSettings(db)).points) {
    throw new ConflictError("Points are switched off.", "points_off");
  }
}

/**
 * A member's balance, read after their row is locked, so no other write to their points can land between the read
 * and the spend.
 *
 * @param tx - The transaction holding the member's lock.
 * @param memberId - The member.
 * @returns The sum of their entries.
 */
async function lockedBalance(tx: Tx, memberId: string): Promise<number> {
  await tx.$queryRaw`SELECT "id" FROM "member" WHERE "id" = ${memberId}::uuid FOR UPDATE`;
  const sum = await tx.pointEntry.aggregate({ where: { memberId }, _sum: { delta: true } });
  return sum._sum.delta ?? 0;
}

/**
 * The household's requests, newest first.
 *
 * @param db - The database client.
 * @param principal - Anyone in the household, or a display (`records.read`: not the contributor).
 * @param status - Only those standing so; every one when left out.
 * @returns Up to 100 requests.
 * @throws ForbiddenError for the contributor or a login without a member.
 */
export async function listRedemptions(
  db: Db,
  principal: Principal,
  status?: Redemption["status"],
): Promise<Redemption[]> {
  authorize(principal, "records.read");
  const rows = await db.redemption.findMany({
    where: status === undefined ? {} : { status },
    include: REDEMPTION_INCLUDE,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: 100,
  });
  return rows.map(toRedemption);
}

/**
 * A member asks for a reward (RWD-4). Nothing is spent until an adult approves it; asking checks only that they could
 * afford it now, as the screens' disabled button does.
 *
 * @param db - The database client.
 * @param principal - The member themselves, an adult or admin, or a display for the column tapped (`rewards.request`).
 * @param rewardId - The reward.
 * @param input - Who asks, and an optional id for the request.
 * @returns The request.
 * @throws ForbiddenError; NotFoundError for an unknown or deleted reward; ConflictError `points_off`, `exists` for an id
 *   already used, `unavailable` for a reward out of reach, `sold_out` past its limit, `already_requested` while the
 *   member's earlier request for it waits, `not_enough_points`; ValidationFailedError `not_eligible` for a member the
 *   reward isn't for, or who earns no points.
 * Side effects: locks the reward (shared) and the member's row; writes `redemption`; publishes a `redemption` notice.
 */
export async function requestReward(
  db: Db,
  principal: Principal,
  rewardId: string,
  input: NewRedemption,
): Promise<Redemption> {
  authorize(principal, "rewards.request", { memberId: input.memberId });
  await requirePointsOn(db);
  return db.$transaction(async (tx) => {
    if (input.id !== undefined && (await tx.redemption.count({ where: { id: input.id } })) > 0) {
      throw new ConflictError("A request with this id already exists.", "exists");
    }
    const [reward] = await tx.$queryRaw<
      { cost: number; active: boolean; quantity: number | null; deleted: boolean }[]
    >`SELECT "cost", "active", "quantity_remaining" AS "quantity", "deleted_at" IS NOT NULL AS "deleted"
      FROM "reward" WHERE "id" = ${rewardId}::uuid FOR SHARE`;
    if (reward === undefined || reward.deleted) throw new NotFoundError("There is no such reward.");
    if (!reward.active) {
      throw new ConflictError("This reward is out of reach for now.", "unavailable");
    }
    if (reward.quantity === 0) throw new ConflictError("None of this reward are left.", "sold_out");
    const member = await tx.member.count({
      where: { id: input.memberId, active: true, role: { not: "contributor" } },
    });
    const listed = await tx.rewardMember.findMany({
      where: { rewardId },
      select: { memberId: true },
    });
    if (
      member === 0 ||
      (listed.length > 0 && !listed.some((row) => row.memberId === input.memberId))
    ) {
      throw new ValidationFailedError("This reward isn't for them.", "not_eligible");
    }
    // The member's lock serializes their requests, so a double tap can't ask twice.
    const balance = await lockedBalance(tx, input.memberId);
    const waiting = await tx.redemption.count({
      where: { rewardId, memberId: input.memberId, status: "requested" },
    });
    if (waiting > 0) {
      throw new ConflictError("They have already asked for this reward.", "already_requested");
    }
    if (balance < reward.cost) {
      throw new ConflictError("They don't have enough points yet.", "not_enough_points");
    }
    const row = await tx.redemption.create({
      data: {
        ...(input.id === undefined ? {} : { id: input.id }),
        rewardId,
        memberId: input.memberId,
        cost: reward.cost,
        requestedBy: describePrincipal(principal),
      },
      include: REDEMPTION_INCLUDE,
    });
    await publishChange(tx, ["redemption"], [row.id]);
    return toRedemption(row);
  });
}

/**
 * The request, locked for the rest of the transaction.
 *
 * @param tx - The transaction.
 * @param id - The request.
 * @returns Its reward, member, status, and cost.
 * @throws NotFoundError for an unknown request.
 * Side effects: locks the redemption's row `FOR UPDATE`.
 */
async function lockRedemption(
  tx: Tx,
  id: string,
): Promise<{ rewardId: string; memberId: string; status: Redemption["status"]; cost: number }> {
  const [row] = await tx.$queryRaw<
    { rewardId: string; memberId: string; status: Redemption["status"]; cost: number }[]
  >`SELECT "reward_id" AS "rewardId", "member_id" AS "memberId", "status", "cost"
    FROM "redemption" WHERE "id" = ${id}::uuid FOR UPDATE`;
  if (row === undefined) throw new NotFoundError("There is no such request.");
  return row;
}

/**
 * Reads a request back after a write.
 *
 * @param tx - The transaction.
 * @param id - The request.
 * @returns It.
 */
async function readRedemption(tx: Tx, id: string): Promise<Redemption> {
  return toRedemption(
    await tx.redemption.findUniqueOrThrow({ where: { id }, include: REDEMPTION_INCLUDE }),
  );
}

/**
 * An adult approves a request, spending its cost from the member's points in the same transaction (RWD-4).
 *
 * SECURITY and correctness: the redemption, the reward, and the member are locked in that order before anything is
 * read, so two approvals of the same request, two for one member, or two for the last of a limited reward run one
 * after the other, and the second sees what the first did. A request approved twice deducts once; a balance never
 * goes below zero for a reward (SPEC RWD's acceptance), though undoing a chore afterwards still may (RWD-1).
 *
 * @param db - The database client.
 * @param principal - An adult or admin, or a display with an adult's PIN (`approvals.decide`).
 * @param id - The request.
 * @returns The request, approved.
 * @throws ForbiddenError; NotFoundError for an unknown request; ConflictError `points_off`, `already_decided` for one
 *   approved or denied already, `unavailable` for a reward deleted or out of reach since, `sold_out` past its limit,
 *   `not_enough_points` for a balance below the cost.
 * Side effects: locks the three rows; writes `point_entry` (reason `redemption`), `reward` (its limit), `redemption`,
 *   and `audit_log`; publishes `redemption`, `points`, and, with a limit, `reward` notices.
 */
export async function approveRedemption(
  db: Db,
  principal: Principal,
  id: string,
): Promise<Redemption> {
  authorize(principal, "approvals.decide");
  await requirePointsOn(db);
  return db.$transaction(async (tx) => {
    const request = await lockRedemption(tx, id);
    if (request.status !== "requested") {
      throw new ConflictError("This request has been answered already.", "already_decided");
    }
    const [reward] = await tx.$queryRaw<
      { active: boolean; quantity: number | null; deleted: boolean }[]
    >`SELECT "active", "quantity_remaining" AS "quantity", "deleted_at" IS NOT NULL AS "deleted"
      FROM "reward" WHERE "id" = ${request.rewardId}::uuid FOR UPDATE`;
    if (reward === undefined || reward.deleted || !reward.active) {
      throw new ConflictError("This reward is no longer available.", "unavailable");
    }
    if (reward.quantity === 0) throw new ConflictError("None of this reward are left.", "sold_out");
    if ((await lockedBalance(tx, request.memberId)) < request.cost) {
      throw new ConflictError("They don't have enough points for it now.", "not_enough_points");
    }
    await appendPoints(tx, principal, {
      memberId: request.memberId,
      delta: -request.cost,
      reason: "redemption",
      refType: "redemption",
      refId: id,
    });
    if (reward.quantity !== null) {
      await tx.reward.update({
        where: { id: request.rewardId },
        data: { quantityRemaining: { decrement: 1 } },
      });
      await publishChange(tx, ["reward"], [request.rewardId]);
    }
    await tx.redemption.update({
      where: { id },
      data: {
        status: "approved",
        decidedByMemberId: actingMemberId(principal),
        decidedAt: fromInstant(nowInstant()),
      },
    });
    await recordAudit(tx, {
      principal,
      action: "redemption.approve",
      entity: "redemption",
      entityId: id,
      diff: { memberId: request.memberId, rewardId: request.rewardId, cost: request.cost },
    });
    await publishChange(tx, ["redemption"], [id]);
    return readRedemption(tx, id);
  });
}

/**
 * An adult denies a request. Nothing was spent, so nothing goes back.
 *
 * @param db - The database client.
 * @param principal - An adult or admin, or a display with an adult's PIN (`approvals.decide`).
 * @param id - The request.
 * @returns The request, denied.
 * @throws ForbiddenError; NotFoundError for an unknown request; ConflictError `already_decided`.
 * Side effects: writes `redemption` and `audit_log`; publishes a `redemption` notice.
 */
export async function denyRedemption(
  db: Db,
  principal: Principal,
  id: string,
): Promise<Redemption> {
  authorize(principal, "approvals.decide");
  return db.$transaction(async (tx) => {
    const request = await lockRedemption(tx, id);
    if (request.status !== "requested") {
      throw new ConflictError("This request has been answered already.", "already_decided");
    }
    await tx.redemption.update({
      where: { id },
      data: {
        status: "denied",
        decidedByMemberId: actingMemberId(principal),
        decidedAt: fromInstant(nowInstant()),
      },
    });
    await recordAudit(tx, {
      principal,
      action: "redemption.deny",
      entity: "redemption",
      entityId: id,
      diff: { memberId: request.memberId, rewardId: request.rewardId },
    });
    await publishChange(tx, ["redemption"], [id]);
    return readRedemption(tx, id);
  });
}

/**
 * Marks an approved reward as handed over. Doing it again changes nothing.
 *
 * @param db - The database client.
 * @param principal - An adult or admin, or a display with an adult's PIN (`approvals.decide`).
 * @param id - The request.
 * @returns The request, fulfilled.
 * @throws ForbiddenError; NotFoundError for an unknown request; ConflictError `not_approved` for one not approved.
 * Side effects: writes `redemption`; publishes a `redemption` notice.
 */
export async function fulfilRedemption(
  db: Db,
  principal: Principal,
  id: string,
): Promise<Redemption> {
  authorize(principal, "approvals.decide");
  return db.$transaction(async (tx) => {
    const request = await lockRedemption(tx, id);
    if (request.status === "fulfilled") return readRedemption(tx, id);
    if (request.status !== "approved") {
      throw new ConflictError("Only an approved reward is handed over.", "not_approved");
    }
    await tx.redemption.update({
      where: { id },
      data: { status: "fulfilled", fulfilledAt: fromInstant(nowInstant()) },
    });
    await publishChange(tx, ["redemption"], [id]);
    return readRedemption(tx, id);
  });
}

/**
 * The member withdraws a request still waiting; it is deleted, since nothing came of it.
 *
 * @param db - The database client.
 * @param principal - The member themselves, an adult or admin, or a display (`rewards.request` for the member).
 * @param id - The request.
 * @throws ForbiddenError; NotFoundError for an unknown request; ConflictError `already_decided` once it's answered.
 * Side effects: deletes the `redemption` row; publishes a `redemption` notice.
 */
export async function withdrawRedemption(db: Db, principal: Principal, id: string): Promise<void> {
  await db.$transaction(async (tx) => {
    const request = await lockRedemption(tx, id);
    authorize(principal, "rewards.request", { memberId: request.memberId });
    if (request.status !== "requested") {
      throw new ConflictError("This request has been answered already.", "already_decided");
    }
    await tx.redemption.delete({ where: { id } });
    await publishChange(tx, ["redemption"], [id]);
  });
}
