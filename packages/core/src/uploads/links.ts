// links.ts: upload links: adults and admins making a private link for a relative without a login, listing the live
// ones, changing whether one approves its photos, and revoking one; and the lookup the public upload page goes through.

// The token is 32 random bytes, shown once and kept as its SHA-256, as calendar feeds keep theirs: a leaked database
// can't upload, and a lost link is revoked and made again.

import { randomBytes } from "node:crypto";
import {
  nowInstant,
  type CreateUploadLinkRequest,
  type Temporal,
  type UploadLink,
  type UploadLinkPatch,
} from "@app/shared";
import { recordAudit } from "../audit";
import { publishChange } from "../changes/notify";
import { sha256Hex } from "../crypto";
import type { Db } from "../db";
import { fromInstant, toInstant } from "../db/dates";
import { NotFoundError } from "../errors";
import { authorize } from "../permissions";
import type { Principal } from "../principal";

/** A link row with its waiting uploads counted, as the list reads it. */
interface LinkRow {
  readonly id: string;
  readonly name: string;
  readonly expiresAt: Date | null;
  readonly lastUsedAt: Date | null;
  readonly createdAt: Date;
  readonly autoApprove: boolean;
  readonly _count: { readonly uploads: number };
}

/**
 * A link as adults see it.
 *
 * @param row - The row with its waiting uploads counted.
 * @returns The link.
 */
function toUploadLink(row: LinkRow): UploadLink {
  return {
    id: row.id,
    name: row.name,
    expiresAt: row.expiresAt === null ? null : toInstant(row.expiresAt),
    lastUsedAt: row.lastUsedAt === null ? null : toInstant(row.lastUsedAt),
    createdAt: toInstant(row.createdAt),
    waiting: row._count.uploads,
    autoApprove: row.autoApprove,
  };
}

const withWaiting = { _count: { select: { uploads: { where: { status: "waiting" as const } } } } };

/**
 * Makes an upload link for a relative.
 *
 * Side effects: writes the `upload_link` row; audits `upload_link.create`; publishes an `upload` notice.
 *
 * @param db - The database client.
 * @param principal - Adults and admins (`approvals.decide`).
 * @param input - Who it's for, how many days it lasts (null for until revoked), and whether its photos are approved as
 *   they arrive (they wait for an adult unless it says so).
 * @param now - The time.
 * @returns The link, and its token, which is never shown again.
 * @throws ForbiddenError for anyone else.
 */
export async function createUploadLink(
  db: Db,
  principal: Principal,
  input: CreateUploadLinkRequest,
  now: Temporal.Instant = nowInstant(),
): Promise<{ link: UploadLink; token: string }> {
  authorize(principal, "approvals.decide");
  const token = randomBytes(32).toString("base64url");
  const autoApprove = input.autoApprove ?? false;
  const row = await db.$transaction(async (tx) => {
    const created = await tx.uploadLink.create({
      data: {
        name: input.name,
        tokenHash: sha256Hex(token),
        expiresAt:
          input.expiresInDays === null
            ? null
            : fromInstant(now.add({ hours: 24 * input.expiresInDays })),
        createdByMemberId: principal.kind === "user" ? principal.memberId : null,
        autoApprove,
      },
      include: withWaiting,
    });
    await recordAudit(tx, {
      principal,
      action: "upload_link.create",
      entity: "upload_link",
      entityId: created.id,
      diff: { name: created.name, expiresInDays: input.expiresInDays, autoApprove },
    });
    await publishChange(tx, ["upload"], [created.id]);
    return created;
  });
  return { link: toUploadLink(row), token };
}

/**
 * The live upload links, newest first: those not revoked, expired ones included so adults see them lapse.
 *
 * @param db - The database client.
 * @param principal - Adults and admins (`approvals.decide`).
 * @returns The links, each with its uploads waiting.
 * @throws ForbiddenError for anyone else.
 */
export async function listUploadLinks(db: Db, principal: Principal): Promise<UploadLink[]> {
  authorize(principal, "approvals.decide");
  const rows = await db.uploadLink.findMany({
    where: { revokedAt: null },
    include: withWaiting,
    orderBy: { createdAt: "desc" },
  });
  return rows.map(toUploadLink);
}

/**
 * Changes whether an upload link's photos are approved as they arrive. It holds for photos sent from now on: those
 * already waiting stay until an adult decides, since they were sent to be looked at first. The link's address, its
 * expiry, and its hour's limit don't change.
 *
 * Side effects: writes the `upload_link` row; audits `upload_link.update`; publishes an `upload` notice.
 *
 * @param db - The database client.
 * @param principal - Adults and admins (`approvals.decide`), who could approve each photo themselves.
 * @param id - The link.
 * @param patch - Whether its photos are approved as they arrive.
 * @returns The link as it is now.
 * @throws ForbiddenError for anyone else; NotFoundError for a link that doesn't exist or is revoked.
 */
export async function updateUploadLink(
  db: Db,
  principal: Principal,
  id: string,
  patch: UploadLinkPatch,
): Promise<UploadLink> {
  authorize(principal, "approvals.decide");
  const row = await db.$transaction(async (tx) => {
    const { count } = await tx.uploadLink.updateMany({
      where: { id, revokedAt: null },
      data: { autoApprove: patch.autoApprove },
    });
    if (count === 0) throw new NotFoundError("There is no such upload link.");
    await recordAudit(tx, {
      principal,
      action: "upload_link.update",
      entity: "upload_link",
      entityId: id,
      diff: { autoApprove: patch.autoApprove },
    });
    await publishChange(tx, ["upload"], [id]);
    return tx.uploadLink.findUniqueOrThrow({ where: { id }, include: withWaiting });
  });
  return toUploadLink(row);
}

/**
 * Revokes an upload link: its page stops answering at once. Uploads already sent still wait for a decision.
 *
 * Side effects: sets `revoked_at`; audits `upload_link.revoke`; publishes an `upload` notice.
 *
 * @param db - The database client.
 * @param principal - Adults and admins (`approvals.decide`).
 * @param id - The link.
 * @param now - The time.
 * @throws ForbiddenError for anyone else; NotFoundError for a link that doesn't exist or is already revoked.
 */
export async function revokeUploadLink(
  db: Db,
  principal: Principal,
  id: string,
  now: Temporal.Instant = nowInstant(),
): Promise<void> {
  authorize(principal, "approvals.decide");
  await db.$transaction(async (tx) => {
    const { count } = await tx.uploadLink.updateMany({
      where: { id, revokedAt: null },
      data: { revokedAt: fromInstant(now) },
    });
    if (count === 0) throw new NotFoundError("There is no such upload link.");
    await recordAudit(tx, {
      principal,
      action: "upload_link.revoke",
      entity: "upload_link",
      entityId: id,
      diff: {},
    });
    await publishChange(tx, ["upload"], [id]);
  });
}

/**
 * The live link a token opens: not revoked and not expired.
 *
 * @param db - The database client.
 * @param token - The token from the page's address.
 * @param now - The time.
 * @returns The link's id and name, and whether it approves its photos, or null for a token that opens none.
 */
export async function liveUploadLink(
  db: Db,
  token: string,
  now: Temporal.Instant = nowInstant(),
): Promise<{ readonly id: string; readonly name: string; readonly autoApprove: boolean } | null> {
  const link = await db.uploadLink.findUnique({
    where: { tokenHash: sha256Hex(token) },
    select: { id: true, name: true, revokedAt: true, expiresAt: true, autoApprove: true },
  });
  if (link?.revokedAt !== null) return null;
  if (link.expiresAt !== null) {
    // An expiring link opens until its moment, then nothing.
    if (toInstant(link.expiresAt).epochMilliseconds <= now.epochMilliseconds) return null;
  }
  return { id: link.id, name: link.name, autoApprove: link.autoApprove };
}
