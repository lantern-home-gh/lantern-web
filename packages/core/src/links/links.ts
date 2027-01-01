// links.ts: linking two households: an invitation's code made and accepted, the handshake between the two servers,
// the links listed, and unlinking, told to the other side with a signed request.

// The handshake is the one request between households that isn't signed, since neither knows the other's key yet: the
// invitation's secret, given by hand, is what proves it. Every request after it is signed (#944).

import {
  LINK_CODE_PREFIX,
  linkHandshakeAnswerSchema,
  nowInstant,
  readLinkCode,
  type LinkCode,
  type LinkHandshake,
  type LinkHandshakeAnswer,
  type LinkView,
  type Temporal,
} from "@app/shared";
import { recordAudit } from "../audit";
import { publishChange } from "../changes/notify";
import { randomToken, secretsEqual, sha256Hex } from "../crypto";
import type { Db, Tx } from "../db";
import { fromInstant, toInstant } from "../db/dates";
import {
  KeysUnreadableError,
  UnauthenticatedError,
  UnavailableError,
  ValidationFailedError,
} from "../errors";
import type { Prisma } from "../generated/prisma/client";
import { uuidv7 } from "../ids";
import { allowedPrivateHosts, createGuardedFetch } from "../net/guarded-fetch";
import { readCappedBytes } from "../net/read-body";
import { authorize } from "../permissions";
import type { Principal } from "../principal";
import { removeLinkedAlbums } from "./albums";
import { removeLeftPhotoFiles } from "./linked-photos";
import { removeLinkedCalendars } from "./calendars";
import { linkKeyState, linkPublicKey } from "./keys";
import { sendLinked, type LinkSendDeps } from "./send";

/** How long an invitation works. */
const INVITATION_HOURS = 1;

/** How long the other server may take to answer the handshake. */
const TIMEOUT_MS = 15_000;

/** What linking needs, and what tests replace. */
export interface LinkDeps extends LinkSendDeps {
  /** This household's address (APP_BASE_URL); the environment's by default. */
  readonly address?: string;
}

/**
 * This household's address, as the other is told it.
 *
 * @param deps - The address, or the environment's.
 * @returns The address, without a trailing slash.
 * @throws ValidationFailedError `no_address` while APP_BASE_URL isn't set.
 */
function ownAddress(deps: LinkDeps): string {
  const address = (deps.address ?? process.env.APP_BASE_URL ?? "").replace(/\/+$/, "");
  if (address === "") throw new ValidationFailedError("APP_BASE_URL isn't set.", "no_address");
  return address;
}

/**
 * This household's name, as the other side shows it.
 *
 * @param db - The database client.
 * @returns The name.
 */
async function ownName(db: Db): Promise<string> {
  const household = await db.household.findFirst({ select: { name: true } });
  return household?.name ?? "Lantern";
}

/** What a link's view reads beside its row: what it shares and receives, none for a link just made. */
const VIEW_INCLUDE = {
  shares: {
    select: { calendarId: true, errorCode: true, stoppedAt: true },
    orderBy: { createdAt: "asc" },
  },
  albumShares: {
    select: { albumId: true, errorCode: true, stoppedAt: true },
    orderBy: { createdAt: "asc" },
  },
  calendars: {
    where: { deletedAt: null },
    select: { id: true, name: true },
    orderBy: { name: "asc" },
  },
  albums: {
    where: { deletedAt: null },
    select: { id: true, name: true },
    orderBy: { name: "asc" },
  },
} satisfies Prisma.LinkInclude;

/**
 * A link as Settings shows it.
 *
 * @param row - The row, with what it shares and receives ({@link VIEW_INCLUDE}).
 * @returns The link.
 */
function toView(row: Prisma.LinkGetPayload<{ include: typeof VIEW_INCLUDE }>): LinkView {
  // A share failing means the other household isn't answering, whichever share it is, one that was stopped included.
  const failing = [...row.shares, ...row.albumShares].some((share) => share.errorCode !== null);
  return {
    id: row.id,
    peerName: row.peerName,
    peerAddress: row.peerAddress,
    sharedCalendarIds: row.shares
      .filter((share) => share.stoppedAt === null)
      .map((share) => share.calendarId),
    sharedAlbumIds: row.albumShares
      .filter((share) => share.stoppedAt === null)
      .map((share) => share.albumId),
    received: { calendars: row.calendars, albums: row.albums },
    lastContactAt: row.lastContactAt === null ? null : toInstant(row.lastContactAt),
    errorCode: failing ? "link_unreachable" : null,
    relinkNeeded: row.relinkNeededAt !== null,
    createdAt: toInstant(row.createdAt),
  };
}

/**
 * Makes an invitation: a code to give the other household's admin, by hand, that works once within the hour. Only its
 * secret's SHA-256 is kept.
 *
 * Side effects: creates the `link_invitation` row; audits `link.invite`.
 *
 * @param db - The database client.
 * @param principal - A signed-in admin only (`household.export`), never a display, even with a PIN.
 * @param deps - This household's address.
 * @returns The code and when it stops working.
 * @throws ForbiddenError for anyone but a signed-in admin; ValidationFailedError `no_address` while APP_BASE_URL isn't set.
 */
export async function createLinkInvitation(
  db: Db,
  principal: Principal,
  deps: LinkDeps = {},
): Promise<{ code: string; expiresAt: Temporal.Instant }> {
  authorize(principal, "household.export");
  // While the link key can't be read (a restore under another key), nothing that the other household would have to
  // check is started: an admin puts the old key back or resets it first (#1947).
  if ((await linkKeyState(db, deps)) === "unreadable") throw new KeysUnreadableError("links");
  const address = ownAddress(deps);
  const secret = randomToken();
  const expiresAt = (deps.now ?? nowInstant()).add({ hours: INVITATION_HOURS });
  const row = await db.$transaction(async (tx) => {
    const created = await tx.linkInvitation.create({
      data: {
        secretHash: sha256Hex(secret),
        expiresAt: fromInstant(expiresAt),
        createdByMemberId: principal.kind === "user" ? principal.memberId : null,
      },
    });
    await recordAudit(tx, {
      principal,
      action: "link.invite",
      entity: "link_invitation",
      entityId: created.id,
    });
    return created;
  });
  const payload = JSON.stringify({
    a: address,
    n: await ownName(db),
    i: row.id,
    s: secret,
  } satisfies LinkCode);
  return { code: `${LINK_CODE_PREFIX}${Buffer.from(payload).toString("base64url")}`, expiresAt };
}

/**
 * An invitation's code read back, as `readLinkCode` in `@app/shared` reads it in the browser too.
 *
 * @param code - As pasted.
 * @returns The inviting household's address and name, the invitation, and its secret; null for anything that isn't a
 *   code.
 */
export function readInvitationCode(code: string): LinkCode | null {
  return readLinkCode(code);
}

/**
 * The link an earlier delivery of the same handshake made: the one naming the accepting side's id for it, its key, and
 * its address. The accepting side mints that id for each acceptance and the secret proves the sender, so a match is
 * the same handshake sent again, after its answer was lost.
 *
 * @param db - The database client or transaction.
 * @param input - The handshake.
 * @returns The link, or null when none matches.
 */
async function linkFromSameHandshake(
  db: Db | Tx,
  input: LinkHandshake,
): Promise<{ id: string } | null> {
  return db.link.findFirst({
    where: {
      peerLinkId: input.linkId,
      peerPublicKey: input.publicKey,
      peerAddress: input.address.replace(/\/+$/, ""),
    },
    select: { id: true },
  });
}

/**
 * The inviting side of the handshake: checks the invitation and its secret, uses it up, and keeps the accepting
 * household's side of the link. An invitation unknown, used, past its hour, or with another secret is refused alike,
 * so a guess learns nothing. The same handshake sent again within the invitation's hour (same secret, link id, key,
 * and address) is answered with the link it made, writing nothing: the accepting side keeps its row only once it has
 * the answer, and retries when the answer is lost, which the single use would otherwise refuse, leaving this side
 * with a link the other doesn't have.
 *
 * Side effects: marks the invitation used and creates the `link` row in one transaction; audits `link.accept`;
 * publishes a `link` notice. Makes this household's link key the first time. A repeated handshake writes nothing.
 *
 * @param db - The database client.
 * @param input - The invitation, its secret, and the accepting side.
 * @param deps - The time and the secret for the key.
 * @returns This side of the link.
 * @throws UnauthenticatedError `link_invitation_invalid`.
 */
export async function receiveLinkHandshake(
  db: Db,
  input: LinkHandshake,
  deps: LinkDeps = {},
): Promise<LinkHandshakeAnswer> {
  const now = deps.now ?? nowInstant();
  const invalid = () =>
    new UnauthenticatedError("That invitation doesn't work.", "link_invitation_invalid");
  const invitation = await db.linkInvitation.findUnique({ where: { id: input.invitationId } });
  if (
    invitation === null ||
    !secretsEqual(invitation.secretHash, sha256Hex(input.secret)) ||
    toInstant(invitation.expiresAt).epochMilliseconds <= now.epochMilliseconds
  ) {
    throw invalid();
  }
  const publicKey = await linkPublicKey(db, deps);
  const linkId = await db.$transaction(async (tx) => {
    // Used once: of two acceptances at once, one finds it already used, and is answered only if it's the same
    // handshake as the one that used it.
    const used = await tx.linkInvitation.updateMany({
      where: { id: invitation.id, usedAt: null },
      data: { usedAt: fromInstant(now) },
    });
    if (used.count === 0) {
      const earlier = await linkFromSameHandshake(tx, input);
      if (earlier === null) throw invalid();
      return earlier.id;
    }
    const created = await tx.link.create({
      data: {
        peerLinkId: input.linkId,
        peerName: input.name,
        peerAddress: input.address.replace(/\/+$/, ""),
        peerPublicKey: input.publicKey,
        lastContactAt: fromInstant(now),
      },
    });
    await recordAudit(tx, {
      principal: { kind: "anonymous" },
      action: "link.accept",
      entity: "link",
      entityId: created.id,
      diff: { peerName: created.peerName, peerAddress: created.peerAddress },
    });
    await publishChange(tx, ["link"], [created.id]);
    return created.id;
  });
  return { linkId, name: await ownName(db), publicKey };
}

/**
 * Sends the handshake to the inviting household and reads its answer.
 *
 * @param send - The fetch.
 * @param peerAddress - The inviting household's address, without a trailing slash.
 * @param handshake - This side of the link.
 * @returns The other side of the link.
 * @throws ValidationFailedError `link_invitation_invalid` when the other household refuses the invitation, or
 *   `link_peer_paused` when its own link key waits for its admin (#1947); any other
 *   error when it can't be reached, fails, or answers something unreadable.
 * Network calls: one POST to `/api/v1/links/accept`.
 */
async function sendHandshake(
  send: typeof fetch,
  peerAddress: string,
  handshake: LinkHandshake,
): Promise<LinkHandshakeAnswer> {
  const response = await send(`${peerAddress}/api/v1/links/accept`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify(handshake),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (response.status === 401) {
    await response.body?.cancel().catch(() => undefined);
    throw new ValidationFailedError("That invitation doesn't work.", "link_invitation_invalid");
  }
  // The inviting household answered, but its own link key waits for its admin (#1947): not a network problem.
  if (response.status === 409) {
    const text = new TextDecoder().decode(await readCappedBytes(response, 64 * 1024));
    if (text.includes('"keys_unreadable"')) {
      throw new ValidationFailedError(
        "That household's Lantern can't link until its admin acts on a notice there.",
        "link_peer_paused",
      );
    }
    throw new Error("The household answered 409.");
  }
  if (!response.ok) throw new Error(`The household answered ${String(response.status)}.`);
  const text = new TextDecoder().decode(await readCappedBytes(response, 64 * 1024));
  return linkHandshakeAnswerSchema.parse(JSON.parse(text));
}

/**
 * The accepting side: reads the code, sends the inviting household this side of the link, and keeps the answer.
 *
 * Network calls: one POST to the inviting household's `/api/v1/links/accept`, through the SSRF guard, and one more
 * after a failure that isn't a refusal. Side effects:
 * creates the `link` row; audits `link.accept`; publishes a `link` notice. Makes this household's link key the
 * first time.
 *
 * @param db - The database client.
 * @param principal - A signed-in admin only (`household.export`), never a display, even with a PIN.
 * @param code - The invitation's code, as pasted.
 * @param deps - This household's address, the fetch, the time, and the secret.
 * @returns The link.
 * @throws ForbiddenError for anyone but a signed-in admin; ValidationFailedError `invalid_code` for text that isn't a code,
 *   `link_invitation_invalid` when the other household refuses it, or `no_address`; UnavailableError
 *   `link_unreachable` when the other household can't be reached or answers something unreadable.
 */
export async function acceptLinkInvitation(
  db: Db,
  principal: Principal,
  code: string,
  deps: LinkDeps = {},
): Promise<LinkView> {
  authorize(principal, "household.export");
  const invitation = readInvitationCode(code);
  if (invitation === null) {
    throw new ValidationFailedError("That isn't an invitation.", "invalid_code");
  }
  const linkId = uuidv7();
  const handshake: LinkHandshake = {
    invitationId: invitation.i,
    secret: invitation.s,
    address: ownAddress(deps),
    linkId,
    name: await ownName(db),
    publicKey: await linkPublicKey(db, deps),
  };
  const peerAddress = invitation.a.replace(/\/+$/, "");
  const send = deps.fetch ?? createGuardedFetch({ allowHosts: allowedPrivateHosts() });
  // Sent once more after a failure other than a refusal: the other side may have kept the link and lost only its
  // answer, and it answers the same handshake again with the link it made rather than refusing the used invitation.
  const answer = await sendHandshake(send, peerAddress, handshake).catch((error: unknown) => {
    if (error instanceof ValidationFailedError) throw error;
    return sendHandshake(send, peerAddress, handshake).catch((again: unknown) => {
      if (again instanceof ValidationFailedError) throw again;
      throw new UnavailableError("The other household can't be reached.", "link_unreachable");
    });
  });
  const link = await db.$transaction(async (tx) => {
    const created = await tx.link.create({
      data: {
        id: linkId,
        peerLinkId: answer.linkId,
        peerName: answer.name,
        peerAddress,
        peerPublicKey: answer.publicKey,
        // It just answered the handshake.
        lastContactAt: fromInstant(deps.now ?? nowInstant()),
      },
      include: VIEW_INCLUDE,
    });
    await recordAudit(tx, {
      principal,
      action: "link.accept",
      entity: "link",
      entityId: created.id,
      diff: { peerName: created.peerName, peerAddress: created.peerAddress },
    });
    await publishChange(tx, ["link"], [created.id]);
    return created;
  });
  return toView(link);
}

/**
 * Every link, the oldest first.
 *
 * @param db - The database client.
 * @param principal - Admins only (`settings.manage`).
 * @returns The links.
 * @throws ForbiddenError for anyone but an admin.
 */
export async function listLinks(db: Db, principal: Principal): Promise<LinkView[]> {
  authorize(principal, "settings.manage");
  const rows = await db.link.findMany({ orderBy: { createdAt: "asc" }, include: VIEW_INCLUDE });
  return rows.map(toView);
}

/**
 * Ends a link, repeatably, and tells the other household with a signed request so it ends its side too. The link
 * goes here whether or not the other answers: either side may end it alone.
 *
 * Network calls: one signed POST to the other household's `/api/v1/links/unlink`, its failure only logged. Side
 * effects: deletes the `link` row, its nonces, and its shares, and softly its linked calendars and their events and
 * its linked albums and their photos, whose files then go; audits `link.remove`; publishes `link`, `calendar`, `event`,
 * `album`, and `photo` notices.
 *
 * @param db - The database client.
 * @param principal - Admins only (`settings.manage`).
 * @param id - The link.
 * @param deps - The fetch, the time, and the secret.
 * @returns Whether the other household was told.
 * @throws ForbiddenError for anyone but an admin.
 */
export async function removeLink(
  db: Db,
  principal: Principal,
  id: string,
  deps: LinkDeps = {},
): Promise<boolean> {
  authorize(principal, "settings.manage");
  // Unlinking deletes this side and then tells the other with a signed request, which would be lost for good.
  // While the link key can't be read (a restore under another key), nothing that the other household would have to
  // check is started: an admin puts the old key back or resets it first (#1947).
  if ((await linkKeyState(db, deps)) === "unreadable") throw new KeysUnreadableError("links");
  const removed = await db.$transaction(async (tx) => {
    const found = await tx.link.findUnique({ where: { id } });
    if (found === null) return null;
    // What the other household shared goes with the link.
    await removeLinkedCalendars(tx, id, null);
    const left = await removeLinkedAlbums(tx, id, null);
    await tx.link.delete({ where: { id } });
    await recordAudit(tx, { principal, action: "link.remove", entity: "link", entityId: id });
    await publishChange(tx, ["link"], [id]);
    return { link: found, left };
  });
  if (removed === null) return false;
  await removeLeftPhotoFiles(db, "/api/v1/links/:id", removed.left);
  const { link } = removed;
  try {
    const answer = await sendLinked(
      db,
      {
        address: link.peerAddress,
        path: "/api/v1/links/unlink",
        linkId: link.peerLinkId,
        body: {},
      },
      deps,
    );
    await answer.body?.cancel().catch(() => undefined);
    return answer.ok;
  } catch {
    return false;
  }
}

/**
 * The other household ended the link: this side's goes too.
 *
 * Side effects: deletes the `link` row, its nonces, and its shares, and softly its linked calendars and their events
 * and its linked albums and their photos, whose files then go; publishes `link`, `calendar`, `event`, `album`, and
 * `photo` notices.
 *
 * @param db - The database client.
 * @param linkId - This side's id for the link, from the verified request.
 */
export async function receiveUnlink(db: Db, linkId: string): Promise<void> {
  const left = await db.$transaction(async (tx) => {
    await removeLinkedCalendars(tx, linkId, null);
    const leaving = await removeLinkedAlbums(tx, linkId, null);
    const { count } = await tx.link.deleteMany({ where: { id: linkId } });
    if (count > 0) await publishChange(tx, ["link"], [linkId]);
    return leaving;
  });
  await removeLeftPhotoFiles(db, "/api/v1/links/unlink", left);
}

/**
 * The public key a request naming a link is checked against: the peer's, for `verifyLinkRequest`.
 *
 * @param db - The database client.
 * @returns The lookup: the key, or null for a link this household doesn't have.
 */
export function linkKeyLookup(db: Db): (linkId: string) => Promise<string | null> {
  return async (linkId) =>
    (await db.link.findUnique({ where: { id: linkId }, select: { peerPublicKey: true } }))
      ?.peerPublicKey ?? null;
}
