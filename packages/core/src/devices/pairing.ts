// pairing.ts: display pairing: an unpaired display asks for a code and polls it with a nonce only it holds; an admin
// approves the code in the app and names the display.

// The display's next poll receives a long-lived token whose hash is the device's credential. Codes expire after ten
// minutes and are purged as new ones are made.

import {
  PAIRING_CODE_ALPHABET,
  PAIRING_CODE_LENGTH,
  NOT_IN_PLAN,
  PAIRING_CODE_TTL_MINUTES,
  Temporal,
  displayLimit,
  nowInstant,
  type Device,
  type DeviceSettingsBody,
  type PairingApproveRequest,
  type PairingCodeResponse,
  type PairingRequest,
} from "@app/shared";
import { randomInt } from "node:crypto";
import { recordAudit } from "../audit";
import { publishChange } from "../changes/notify";
import { randomToken, sha256Hex } from "../crypto";
import type { Db, Tx } from "../db";
import { fromInstant, toInstant } from "../db/dates";
import { serializable } from "../db/transaction";
import { ConflictError, ForbiddenError, NotFoundError } from "../errors";
import { Prisma } from "../generated/prisma/client";
import { authorize } from "../permissions";
import { getPlan } from "../plan";
import type { Principal } from "../principal";
import { deviceInclude, toDevice } from "./devices";

/** How many unapproved codes may exist at once: more means something is hammering the endpoint. */
const MAX_PENDING_CODES = 100;

/** Displays narrower than this open on the schedule view, which reads better on small screens (plan question Q10). */
const SCHEDULE_BELOW_WIDTH = 1400;

/** What Lantern Display, the Google TV app, ends its web view's user agent with: its name and its version. */
const TV_APP_USER_AGENT = /(?:^| )LanternDisplay\/\d[\w.-]{0,31}$/;

/**
 * What a new display from the Google TV app starts with: a TV is worked with a remote, so nobody touches it (DSP-11).
 * An admin can turn it off like any setting.
 */
const TV_APP_SETTINGS = { noTouch: true } as const satisfies DeviceSettingsBody;

/**
 * Whether a request comes from Lantern Display, the Google TV app, going by its user agent. Only a hint: the request is
 * anonymous and can claim any user agent, so this may pick a new display's defaults and must never grant anything.
 *
 * @param userAgent - The `User-Agent` header, or `null` without one.
 * @returns Whether it ends in the app's name and version.
 */
export function isTvApp(userAgent: string | null): boolean {
  return userAgent !== null && TV_APP_USER_AGENT.test(userAgent);
}

/**
 * Makes a pairing code for a display.
 *
 * @param db - The database client.
 * @param request - The display's nonce (hashed before storing) and viewport width.
 * @param userAgent - The request's `User-Agent` header. Only whether it's the Google TV app's is stored
 *   ({@link isTvApp}).
 * @returns The code and when it expires.
 * @throws ConflictError `too_many_codes` when too many unapproved codes are pending.
 *
 * Side effects: deletes expired unapproved codes; writes `pairing_code`.
 */
export async function createPairingCode(
  db: Db,
  request: PairingRequest,
  userAgent: string | null = null,
): Promise<PairingCodeResponse> {
  const now = nowInstant();
  // Lazy purge: a daily job isn't worth its own plumbing for rows this small.
  await db.pairingCode.deleteMany({
    where: { expiresAt: { lt: fromInstant(now) }, deviceId: null },
  });
  const pending = await db.pairingCode.count({ where: { deviceId: null } });
  if (pending >= MAX_PENDING_CODES) {
    throw new ConflictError(
      "Too many displays are waiting to pair; try again in a few minutes.",
      "too_many_codes",
    );
  }
  const expiresAt = now.add({ minutes: PAIRING_CODE_TTL_MINUTES });
  // A collision among a few dozen live codes is unlikely; a retry covers it.
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const code = generateCode();
    try {
      await db.pairingCode.create({
        data: {
          code,
          clientNonceHash: sha256Hex(request.nonce),
          viewportWidth: request.viewportWidth ?? null,
          tvApp: isTvApp(userAgent),
          expiresAt: fromInstant(expiresAt),
        },
      });
      return { code, expiresAt };
    } catch (error) {
      if (!(error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002")) {
        throw error;
      }
    }
  }
  throw new ConflictError("Couldn't make a pairing code; try again.", "retry");
}

/**
 * A random code from the look-alike-free alphabet.
 *
 * @returns Six characters.
 */
export function generateCode(): string {
  return Array.from(
    { length: PAIRING_CODE_LENGTH },
    () => PAIRING_CODE_ALPHABET[randomInt(PAIRING_CODE_ALPHABET.length)] ?? "A",
  ).join("");
}

/** What a poll answers: still pending, or approved with the device and the token to keep. */
export type PollResult =
  | { readonly status: "pending" }
  | { readonly status: "approved"; readonly device: Device; readonly token: string };

/**
 * The display polls its code. Once approved, the display receives its token exactly once and the code is gone.
 *
 * @param db - The database client.
 * @param code - The code on screen.
 * @param nonce - The nonce the display made with the code.
 * @returns Pending, or the device and its token.
 * @throws NotFoundError for an unknown or expired code (or one already claimed); ForbiddenError `wrong_nonce` when
 *   the nonce doesn't match: someone who only saw the code can't claim the device.
 *
 * Side effects: on approval, writes the device's token hash and deletes the code.
 */
export async function pollPairingCode(db: Db, code: string, nonce: string): Promise<PollResult> {
  const now = nowInstant();
  const row = await db.pairingCode.findUnique({ where: { code }, include: { device: true } });
  if (row === null || Temporal.Instant.compare(toInstant(row.expiresAt), now) < 0) {
    throw new NotFoundError("This pairing code isn't valid any more.");
  }
  if (sha256Hex(nonce) !== row.clientNonceHash) {
    throw new ForbiddenError("This code belongs to another display.", "wrong_nonce");
  }
  if (row.device === null) return { status: "pending" };
  const deviceId = row.device.id;
  const token = randomToken(32);
  const device = await serializable(
    db,
    "The display was paired meanwhile; try again.",
    async (tx) => {
      // Only a device without a token can take one: a second poll with the same code finds the row gone.
      const claimed = await tx.device.updateMany({
        where: { id: deviceId, tokenHash: null },
        data: { tokenHash: sha256Hex(token), lastSeenAt: fromInstant(now) },
      });
      if (claimed.count === 0) throw new NotFoundError("This pairing code isn't valid any more.");
      await tx.pairingCode.delete({ where: { id: row.id } });
      return tx.device.findUniqueOrThrow({ where: { id: deviceId }, include: deviceInclude });
    },
  );
  return { status: "approved", device: toDevice(device), token };
}

/**
 * An admin approves a code and names the display (DSP-1). The display becomes its own principal; the admin's
 * session is never handed to it. A display from the Google TV app starts with No touch on (DSP-11).
 *
 * @param db - The database client.
 * @param principal - Who approves: an admin signed in to the app.
 * @param code - The code the display shows.
 * @param request - The display's name.
 * @returns The new device.
 * @throws ForbiddenError (`admin_only`, or for a display trying to approve; `not_in_plan` when the household's plan
 *   has all the displays it keeps, HOST-1); NotFoundError for an unknown, expired, or already approved code.
 *
 * Side effects: writes `device`, links the code to it, writes `audit_log`, publishes a `device` change notice.
 */
export async function approvePairingCode(
  db: Db,
  principal: Principal,
  code: string,
  request: PairingApproveRequest,
): Promise<Device> {
  authorize(principal, "settings.manage");
  if (principal.kind !== "user" || principal.memberId === null) {
    throw new ForbiddenError("Only a signed-in admin can pair a display.", "admin_only");
  }
  const { memberId } = principal;
  const now = nowInstant();
  return serializable(db, "Someone else paired this display just now; try again.", async (tx) => {
    const row = await tx.pairingCode.findUnique({ where: { code } });
    if (row === null) throw new NotFoundError("This pairing code isn't valid any more.");
    const claimed = row.deviceId !== null;
    const expired = Temporal.Instant.compare(toInstant(row.expiresAt), now) < 0;
    if (claimed || expired) throw new NotFoundError("This pairing code isn't valid any more.");
    // Counted inside the serializable transaction, so two approvals at once can't both pass the plan's limit.
    const limit = displayLimit(getPlan());
    if (limit !== null && (await tx.device.count({ where: { revokedAt: null } })) >= limit) {
      throw new ForbiddenError("This household's plan has one wall display.", NOT_IN_PLAN);
    }
    const device = await tx.device.create({
      data: {
        name: request.name,
        pairedAt: fromInstant(now),
        pairedByMemberId: memberId,
        defaultView:
          row.viewportWidth !== null && row.viewportWidth < SCHEDULE_BELOW_WIDTH
            ? "schedule"
            : "week",
        ...(row.tvApp ? { settings: TV_APP_SETTINGS } : {}),
        pairingCode: { connect: { id: row.id } },
      },
      include: deviceInclude,
    });
    await tx.pairingCode.update({ where: { id: row.id }, data: { approvedByMemberId: memberId } });
    await recordAudit(tx, {
      principal,
      action: "device.pair",
      entity: "device",
      entityId: device.id,
      diff: {
        name: device.name,
        defaultView: device.defaultView,
        ...(row.tvApp ? { settings: TV_APP_SETTINGS } : {}),
      },
    });
    await publishChange(tx, ["device"], [device.id]);
    return toDevice(device);
  });
}

/**
 * Deletes expired, unapproved codes.
 *
 * @param db - The client or transaction.
 * @returns How many were removed.
 */
export async function purgeExpiredCodes(db: Db | Tx): Promise<number> {
  const result = await db.pairingCode.deleteMany({
    where: { expiresAt: { lt: fromInstant(nowInstant()) }, deviceId: null },
  });
  return result.count;
}

/**
 * Pairs a display at once, without a code: for the browser demo, whose page can't show a pairing code to approve and
 * holds its display's token itself, sending it as a bearer (SITE-6). Never reachable from a route.
 *
 * @param db - The database.
 * @param input - The display's name, and the admin it's recorded as paired by.
 * @param input.name - Such as "Kitchen display".
 * @param input.pairedByMemberId - The admin.
 * @returns The device's id and its token, shown this once; only its SHA-256 is stored.
 * Side effects: writes a `device` row with the default settings.
 */
export async function createPairedDisplay(
  db: Db,
  input: { readonly name: string; readonly pairedByMemberId: string },
): Promise<{ readonly id: string; readonly token: string }> {
  const token = randomToken(32);
  const device = await db.device.create({
    data: {
      name: input.name,
      tokenHash: sha256Hex(token),
      pairedAt: fromInstant(nowInstant()),
      pairedByMemberId: input.pairedByMemberId,
    },
  });
  return { id: device.id, token };
}
