// ledger.ts: the points ledger: appending to a member's points under a lock on their row, their balance as a sum of
// their entries, a page of them, and an adult's bonus or penalty.

import type { Balance, LedgerResponse, PointEntry, PointsAdjustment } from "@app/shared";
import { recordAudit } from "../audit";
import { publishChange } from "../changes/notify";
import type { Db, Tx } from "../db";
import { toInstant } from "../db/dates";
import { ConflictError, NotFoundError } from "../errors";
import { getHouseholdSettings } from "../household/household";
import { authorize } from "../permissions";
import { describePrincipal, type Principal } from "../principal";

/** Why points change, as the ledger stores it. */
export type PointReason = PointEntry["reason"];

/** An entry as its writer gives it: a completion, a reversal, a redemption, a bonus or a penalty. */
export interface NewPointEntry {
  readonly memberId: string;
  /** Never zero; negative for a penalty, a redemption, or a reversal. */
  readonly delta: number;
  readonly reason: PointReason;
  /** What it was for, such as `chore_occurrence` and its key; none for a bonus or a penalty. */
  readonly refType?: string;
  readonly refId?: string;
  readonly note?: string;
}

/** A ledger row, as the mapper reads it. */
interface EntryRow {
  readonly id: string;
  readonly memberId: string;
  readonly delta: number;
  readonly reason: PointReason;
  readonly refType: string | null;
  readonly refId: string | null;
  readonly note: string | null;
  readonly createdAt: Date;
}

/**
 * A ledger row on the wire.
 *
 * @param row - The row.
 * @returns The entry.
 */
function toEntry(row: EntryRow): PointEntry {
  return {
    id: row.id,
    memberId: row.memberId,
    delta: row.delta,
    reason: row.reason,
    refType: row.refType,
    refId: row.refId,
    note: row.note,
    createdAt: toInstant(row.createdAt),
  };
}

/**
 * Appends an entry to a member's points, inside the caller's transaction (RWD-2). It locks the member's row first, so
 * writes to one member's points serialize: a spend that checks the balance first (M7's redemptions) can't race another
 * write, and a reversal lands after what it reverses. A balance may go below zero, as when points already spent are
 * taken back (RWD-1); nothing here refuses it.
 *
 * @param tx - The caller's transaction.
 * @param principal - Who is writing, named on the entry as audit rows name principals.
 * @param entry - The entry.
 * @returns The entry as saved.
 * @throws NotFoundError for an unknown member.
 *
 * Side effects: locks the member's row `FOR UPDATE` until the transaction ends; writes `point_entry`; publishes a
 * `points` notice.
 */
export async function appendPoints(
  tx: Tx,
  principal: Principal,
  entry: NewPointEntry,
): Promise<PointEntry> {
  const locked = await tx.$queryRaw<{ id: string }[]>`
    SELECT "id" FROM "member" WHERE "id" = ${entry.memberId}::uuid FOR UPDATE`;
  if (locked.length === 0) throw new NotFoundError("There is no such member.");
  const row = await tx.pointEntry.create({
    data: {
      memberId: entry.memberId,
      delta: entry.delta,
      reason: entry.reason,
      refType: entry.refType ?? null,
      refId: entry.refId ?? null,
      note: entry.note ?? null,
      createdBy: describePrincipal(principal),
    },
  });
  await publishChange(tx, ["points"], [entry.memberId]);
  return toEntry(row);
}

/**
 * Checks a member exists.
 *
 * @param db - The database client.
 * @param memberId - The member.
 * @throws NotFoundError for an unknown member.
 */
async function requireMember(db: Db, memberId: string): Promise<void> {
  if ((await db.member.findUnique({ where: { id: memberId }, select: { id: true } })) === null) {
    throw new NotFoundError("There is no such member.");
  }
}

/**
 * A member's balance: the sum of their entries, never a stored total (RWD-2).
 *
 * @param db - The database client.
 * @param principal - Anyone in the household (`records.read`: not the contributor).
 * @param memberId - The member.
 * @returns The balance, which may be below zero.
 * @throws ForbiddenError; NotFoundError for an unknown member.
 */
export async function balanceOf(db: Db, principal: Principal, memberId: string): Promise<Balance> {
  authorize(principal, "records.read");
  await requireMember(db, memberId);
  const sum = await db.pointEntry.aggregate({ where: { memberId }, _sum: { delta: true } });
  return { memberId, balance: sum._sum.delta ?? 0 };
}

/**
 * A page of a member's entries, newest first. Ids are UUIDv7, ordered by when they were made, so a page continues
 * from the last id shown.
 *
 * @param db - The database client.
 * @param principal - Anyone in the household (`records.read`: not the contributor).
 * @param memberId - The member.
 * @param page - Where the page starts and how long it is.
 * @param page.before - The last entry already shown; none for the newest.
 * @param page.limit - How many entries.
 * @returns The entries, and the id to continue before, or null at the ledger's start.
 * @throws ForbiddenError; NotFoundError for an unknown member.
 */
export async function ledgerOf(
  db: Db,
  principal: Principal,
  memberId: string,
  page: { readonly before?: string | undefined; readonly limit: number },
): Promise<LedgerResponse> {
  authorize(principal, "records.read");
  await requireMember(db, memberId);
  const rows = await db.pointEntry.findMany({
    where: { memberId, ...(page.before === undefined ? {} : { id: { lt: page.before } }) },
    orderBy: { id: "desc" },
    take: page.limit + 1,
  });
  const entries = rows.slice(0, page.limit).map(toEntry);
  return {
    entries,
    nextBefore: rows.length > page.limit ? (entries.at(-1)?.id ?? null) : null,
  };
}

/**
 * An adult's bonus or penalty, with a note (RWD-2).
 *
 * @param db - The database client.
 * @param principal - An adult or admin, or a display with an adult's PIN (`activities.write`).
 * @param input - Whose points, by how much (above zero for a bonus, below for a penalty), and why.
 * @returns The entry.
 * @throws ForbiddenError; NotFoundError for an unknown member; ConflictError (`points_off`) while points are switched
 *   off (RWD-8), whose bonuses hide with the balances.
 *
 * Side effects: everything {@link appendPoints} does, and a `points.adjust` audit row.
 */
export async function adjustPoints(
  db: Db,
  principal: Principal,
  input: PointsAdjustment,
): Promise<PointEntry> {
  authorize(principal, "activities.write");
  if (!(await getHouseholdSettings(db)).points) {
    throw new ConflictError("Points are switched off.", "points_off");
  }
  return db.$transaction(async (tx) => {
    const entry = await appendPoints(tx, principal, {
      memberId: input.memberId,
      delta: input.delta,
      reason: input.delta > 0 ? "bonus" : "penalty",
      note: input.note,
    });
    await recordAudit(tx, {
      principal,
      action: "points.adjust",
      entity: "point_entry",
      entityId: entry.id,
      diff: input,
    });
    return entry;
  });
}
