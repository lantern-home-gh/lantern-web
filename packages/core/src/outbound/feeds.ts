// feeds.ts: outbound feeds stored: making them, changing, rotating, and revoking their links, and finding the feed
// behind a link.

// A link's token is 256 random bits, stored as its SHA-256 and shown once, so a leaked database doesn't leak working
// links; rotating gives a new link and kills the old one.

import { randomBytes } from "node:crypto";
import {
  Temporal,
  nowInstant,
  type NewOutboundFeed,
  type OutboundFeed,
  type OutboundFeedUpdate,
  type OutboundFeedWithLink,
} from "@app/shared";
import { recordAudit } from "../audit";
import { publishChange } from "../changes/notify";
import { checkMembers } from "../members/check";
import { sha256Hex } from "../crypto";
import type { Db, Tx } from "../db";
import { fromInstant, toInstant } from "../db/dates";
import { serializable } from "../db/transaction";
import { NotFoundError } from "../errors";
import { authorize } from "../permissions";
import type { Principal } from "../principal";
import type { OutboundFeedConfig } from "./render";

const RETRY = "Someone else changed the calendar feeds just now; try again.";

const feedInclude = { members: { select: { memberId: true } } } as const;

/** A token as it appears in a link: 43 base64url characters. */
export const FEED_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

/**
 * The household's feeds that still work, oldest first.
 *
 * @param db - The database client.
 * @param principal - Admins and adults.
 * @returns The feeds, without their links.
 * @throws ForbiddenError for children, contributors, and displays without a PIN.
 */
export async function listOutboundFeeds(db: Db, principal: Principal): Promise<OutboundFeed[]> {
  authorize(principal, "feeds.manage");
  const rows = await db.outboundFeed.findMany({
    where: { revokedAt: null },
    include: feedInclude,
    orderBy: { createdAt: "asc" },
  });
  return rows.map(toFeed);
}

/**
 * Makes a feed and its link.
 *
 * @param db - The database client.
 * @param principal - Admins and adults.
 * @param input - The name, whose events, and whether imported calendars and notes go out.
 * @param baseUrl - The public URL the link starts with (`APP_BASE_URL`).
 * @returns The feed with its link, which is never shown again.
 * @throws ForbiddenError; ValidationFailedError `unknown_member`.
 *
 * Side effects: writes `outbound_feed`, `outbound_feed_member`, and `audit_log`; publishes an `outbound_feed` notice.
 */
export async function createOutboundFeed(
  db: Db,
  principal: Principal,
  input: NewOutboundFeed,
  baseUrl: string,
): Promise<OutboundFeedWithLink> {
  authorize(principal, "feeds.manage");
  const token = newToken();
  const row = await serializable(db, RETRY, async (tx) => {
    const memberIds = input.memberIds === null ? [] : await checkMembers(tx, input.memberIds);
    const created = await tx.outboundFeed.create({
      data: {
        name: input.name,
        family: input.memberIds === null,
        includeImported: input.includeImported,
        includeNotes: input.includeNotes,
        tokenHash: sha256Hex(token),
        createdByMemberId: principal.kind === "user" ? principal.memberId : null,
        members: { create: memberIds.map((memberId) => ({ memberId })) },
      },
      include: feedInclude,
    });
    await recordAudit(tx, {
      principal,
      action: "outbound_feed.create",
      entity: "outbound_feed",
      entityId: created.id,
      diff: {
        name: input.name,
        family: input.memberIds === null,
        includeImported: input.includeImported,
        includeNotes: input.includeNotes,
      },
    });
    await publishChange(tx, ["outbound_feed"], [created.id]);
    return created;
  });
  return { ...toFeed(row), url: feedUrl(baseUrl, token) };
}

/**
 * Changes a feed; its link stays the same.
 *
 * @param db - The database client.
 * @param principal - Admins and adults.
 * @param id - The feed.
 * @param patch - The fields to change.
 * @returns The feed.
 * @throws ForbiddenError; NotFoundError for an unknown or revoked feed; ValidationFailedError `unknown_member`.
 *
 * Side effects: writes `outbound_feed`, `outbound_feed_member`, and `audit_log`; publishes an `outbound_feed` notice.
 */
export async function updateOutboundFeed(
  db: Db,
  principal: Principal,
  id: string,
  patch: OutboundFeedUpdate,
): Promise<OutboundFeed> {
  authorize(principal, "feeds.manage");
  return serializable(db, RETRY, async (tx) => {
    await findLive(tx, id);
    const memberIds =
      patch.memberIds === undefined || patch.memberIds === null
        ? patch.memberIds
        : await checkMembers(tx, patch.memberIds);
    const row = await tx.outboundFeed.update({
      where: { id },
      data: {
        ...(patch.name === undefined ? {} : { name: patch.name }),
        ...(patch.includeImported === undefined ? {} : { includeImported: patch.includeImported }),
        ...(patch.includeNotes === undefined ? {} : { includeNotes: patch.includeNotes }),
        ...(memberIds === undefined
          ? {}
          : {
              family: memberIds === null,
              members: {
                deleteMany: {},
                create: (memberIds ?? []).map((memberId) => ({ memberId })),
              },
            }),
      },
      include: feedInclude,
    });
    await recordAudit(tx, {
      principal,
      action: "outbound_feed.update",
      entity: "outbound_feed",
      entityId: id,
      diff: { fields: Object.keys(patch) },
    });
    await publishChange(tx, ["outbound_feed"], [id]);
    return toFeed(row);
  });
}

/**
 * Gives a feed a new link: the old one stops working at once, and subscribers must use the new one.
 *
 * @param db - The database client.
 * @param principal - Admins and adults.
 * @param id - The feed.
 * @param baseUrl - The public URL the link starts with.
 * @returns The feed with its new link, which is never shown again.
 * @throws ForbiddenError; NotFoundError for an unknown or revoked feed.
 *
 * Side effects: writes `outbound_feed` and `audit_log`; publishes an `outbound_feed` notice.
 */
export async function rotateOutboundFeedToken(
  db: Db,
  principal: Principal,
  id: string,
  baseUrl: string,
): Promise<OutboundFeedWithLink> {
  authorize(principal, "feeds.manage");
  const token = newToken();
  const row = await serializable(db, RETRY, async (tx) => {
    await findLive(tx, id);
    const updated = await tx.outboundFeed.update({
      where: { id },
      data: { tokenHash: sha256Hex(token), lastFetchedAt: null },
      include: feedInclude,
    });
    await recordAudit(tx, {
      principal,
      action: "outbound_feed.rotate",
      entity: "outbound_feed",
      entityId: id,
    });
    await publishChange(tx, ["outbound_feed"], [id]);
    return updated;
  });
  return { ...toFeed(row), url: feedUrl(baseUrl, token) };
}

/**
 * Revokes a feed: its link answers 404 from now on, and it leaves the list. The row stays for the audit trail.
 *
 * @param db - The database client.
 * @param principal - Admins and adults.
 * @param id - The feed.
 * @throws ForbiddenError; NotFoundError for an unknown or already revoked feed.
 *
 * Side effects: writes `outbound_feed` and `audit_log`; publishes an `outbound_feed` notice.
 */
export async function revokeOutboundFeed(db: Db, principal: Principal, id: string): Promise<void> {
  authorize(principal, "feeds.manage");
  await serializable(db, RETRY, async (tx) => {
    const row = await findLive(tx, id);
    await tx.outboundFeed.update({
      where: { id },
      data: { revokedAt: fromInstant(nowInstant()) },
    });
    await recordAudit(tx, {
      principal,
      action: "outbound_feed.revoke",
      entity: "outbound_feed",
      entityId: id,
      diff: { name: row.name },
    });
    await publishChange(tx, ["outbound_feed"], [id]);
  });
}

/**
 * The feed behind a link's token, for the public `/feeds/<token>.ics`, and a note that it was fetched. The token is
 * looked up by its SHA-256, so the comparison never runs over the secret itself.
 *
 * @param db - The database client.
 * @param token - The token from the link.
 * @param now - The moment of the fetch.
 * @returns What to render, or `null` for an unknown, malformed, or revoked token.
 *
 * Side effects: sets `last_fetched_at`.
 */
export async function feedForToken(
  db: Db,
  token: string,
  now: Temporal.Instant = nowInstant(),
): Promise<OutboundFeedConfig | null> {
  if (!FEED_TOKEN_PATTERN.test(token)) return null;
  const row = await db.outboundFeed.findUnique({
    where: { tokenHash: sha256Hex(token) },
    include: feedInclude,
  });
  if (row?.revokedAt !== null) return null;
  await db.outboundFeed.update({
    where: { id: row.id },
    data: { lastFetchedAt: fromInstant(now) },
  });
  return {
    name: row.name,
    memberIds: row.family ? null : row.members.map((member) => member.memberId),
    includeImported: row.includeImported,
    includeNotes: row.includeNotes,
  };
}

async function findLive(tx: Tx, id: string) {
  const row = await tx.outboundFeed.findFirst({ where: { id, revokedAt: null } });
  if (row === null) throw new NotFoundError("There is no such feed.");
  return row;
}

function newToken(): string {
  return randomBytes(32).toString("base64url");
}

function feedUrl(baseUrl: string, token: string): string {
  return new URL(`/feeds/${token}.ics`, baseUrl).toString();
}

function toFeed(row: {
  id: string;
  name: string;
  family: boolean;
  includeImported: boolean;
  includeNotes: boolean;
  lastFetchedAt: Date | null;
  createdAt: Date;
  members: { memberId: string }[];
}): OutboundFeed {
  return {
    id: row.id,
    name: row.name,
    memberIds: row.family ? null : row.members.map((member) => member.memberId),
    includeImported: row.includeImported,
    includeNotes: row.includeNotes,
    lastFetchedAt: row.lastFetchedAt === null ? null : toInstant(row.lastFetchedAt),
    createdAt: toInstant(row.createdAt),
  };
}
