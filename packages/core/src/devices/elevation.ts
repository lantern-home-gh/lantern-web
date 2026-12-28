// elevation.ts: the parental lock: an adult's or admin's PIN lends their permissions to a display for a few minutes.

// Wrong PINs count against the member across every display (five lock entry for five minutes); each display is also
// rate-limited, so a guessing script gets nowhere. docs/decisions/60-pin-elevation.md.

import {
  ELEVATION_RATE_LIMIT,
  PIN_LOCKOUT_MINUTES,
  PIN_MAX_ATTEMPTS,
  Temporal,
  nowInstant,
  type DeviceElevation,
  type ElevateRequest,
} from "@app/shared";
import { recordAudit } from "../audit";
import { publishChange } from "../changes/notify";
import type { Db } from "../db";
import { fromInstant } from "../db/dates";
import { ForbiddenError } from "../errors";
import { getHouseholdSettings } from "../household/household";
import { verifyPin } from "../members/pin";
import type { Principal } from "../principal";

/**
 * A sliding-window counter per key, in memory: enough for the one web process a household runs, and a lost count
 * on restart only lets a display try again sooner.
 */
/** The most keys a limiter keeps at once. */
const MAX_KEYS = 10_000;

/**
 *
 */
export class AttemptLimiter {
  private readonly attempts = new Map<string, Temporal.Instant[]>();

  /**
   * A limiter.
   *
   * @param limit - Attempts allowed in a window.
   * @param windowSeconds - The window's length.
   */
  constructor(
    private readonly limit: number,
    private readonly windowSeconds: number,
  ) {}

  /**
   * Records an attempt and says whether it was within the limit.
   *
   * @param key - What is limited (a device id).
   * @param now - The current instant.
   * @returns `true` while the key is under its limit.
   */
  allow(key: string, now: Temporal.Instant): boolean {
    const since = now.subtract({ seconds: this.windowSeconds });
    const live = (at: Temporal.Instant) => Temporal.Instant.compare(at, since) > 0;
    // The map is capped, dropping keys whose attempts have all expired once it fills: some keys are what a stranger
    // types (a feed's token, an email), and keeping every one grew the process without bound (#1354).
    if (this.attempts.size >= MAX_KEYS) {
      // Attempts are kept in order, so a key's last one says whether any is live.
      for (const [other, times] of this.attempts) {
        const last = times.at(-1);
        if (last === undefined || !live(last)) this.attempts.delete(other);
      }
      // Still crowded with live keys: the oldest go, down to nine tenths, so a flood sweeps once per thousand keys
      // rather than on every request. A key dropped this way starts over, which errs on letting a flood's victims
      // through rather than refusing everyone.
      for (const other of this.attempts.keys()) {
        if (this.attempts.size < MAX_KEYS * 0.9) break;
        this.attempts.delete(other);
      }
    }
    const recent = (this.attempts.get(key) ?? []).filter(live);
    recent.push(now);
    // Deleted first so the key moves to the end of the map's order, which is what "oldest" means above.
    this.attempts.delete(key);
    this.attempts.set(key, recent);
    return recent.length <= this.limit;
  }

  /**
   * How many keys it holds, for tests.
   *
   * @returns The count.
   */
  get size(): number {
    return this.attempts.size;
  }
}

/** The process-wide limiter the routes use. */
export const elevationLimiter = new AttemptLimiter(
  ELEVATION_RATE_LIMIT.attempts,
  ELEVATION_RATE_LIMIT.windowSeconds,
);

export interface ElevationOptions {
  /** The current instant; tests inject one. */
  readonly now?: Temporal.Instant;
  /** The per-device limiter; tests inject their own. */
  readonly limiter?: AttemptLimiter;
}

/**
 * Elevates a display with a member's PIN.
 *
 * @param db - The database client.
 * @param principal - The display; a person can't elevate (they have their own permissions).
 * @param input - The member tapped and the PIN entered.
 * @param options - The clock and the limiter.
 * @returns The elevation: the member and when it ends.
 * @throws ForbiddenError: `rate_limited` when the display has tried too often; `pin_not_allowed` for a member who
 *   isn't an active adult or admin with a PIN; `pin_locked` while the member's entry is locked; `wrong_pin`.
 *
 * Side effects: counts a wrong PIN on `member_pin` (and locks after five), replaces the display's row in
 * `device_elevation`, writes `audit_log` as the member on the display, and publishes a `device` notice.
 */
export async function elevateDevice(
  db: Db,
  principal: Principal,
  input: ElevateRequest,
  options: ElevationOptions = {},
): Promise<DeviceElevation> {
  if (principal.kind !== "device" && principal.kind !== "device-elevated") {
    throw new ForbiddenError("Only a display is unlocked with a PIN.");
  }
  const now = options.now ?? nowInstant();
  const limiter = options.limiter ?? elevationLimiter;
  if (!limiter.allow(principal.deviceId, now)) {
    throw new ForbiddenError("Too many attempts from this display; wait a minute.", "rate_limited");
  }
  const member = await db.member.findUnique({
    where: { id: input.memberId },
    include: { pin: true },
  });
  if (
    member === null ||
    !member.active ||
    (member.role !== "admin" && member.role !== "adult") ||
    member.pin === null
  ) {
    throw new ForbiddenError("That member can't unlock a display.", "pin_not_allowed");
  }
  // Each attempt is counted before the PIN is checked, in one statement that also refuses while the entry is locked or
  // every attempt allowed is already counted. Read, checked (scrypt takes a while), then written back, a burst of
  // guesses all wrote the same count, so the lockout came after about fifty rather than five (#1354); counted first,
  // no more than PIN_MAX_ATTEMPTS can be in flight across every display. Outside any transaction, so the count
  // survives the error that follows a wrong PIN.
  const claimed = await db.$queryRaw<{ failed_attempts: number }[]>`
    UPDATE "member_pin"
    SET "failed_attempts" = "failed_attempts" + 1, "updated_at" = ${fromInstant(now)}
    WHERE "member_id" = ${member.id}::uuid
      AND "failed_attempts" < ${PIN_MAX_ATTEMPTS}
      AND ("locked_until" IS NULL OR "locked_until" <= ${fromInstant(now)})
    RETURNING "failed_attempts"`;
  const attempt = claimed[0]?.failed_attempts;
  if (attempt === undefined) {
    throw new ForbiddenError("Too many wrong PINs; try again later.", "pin_locked");
  }
  if (!(await verifyPin(input.pin, member.pin.pinHash))) {
    // The last attempt allowed locks the entry; the count starts again once the lock ends.
    if (attempt >= PIN_MAX_ATTEMPTS) {
      await db.memberPin.update({
        where: { memberId: member.id },
        data: {
          failedAttempts: 0,
          lockedUntil: fromInstant(now.add({ minutes: PIN_LOCKOUT_MINUTES })),
        },
      });
    }
    throw new ForbiddenError("Wrong PIN.", "wrong_pin");
  }
  const settings = await getHouseholdSettings(db);
  const expiresAt = now.add({ minutes: settings.elevationMinutes });
  const elevated: Principal = {
    kind: "device-elevated",
    deviceId: principal.deviceId,
    memberId: member.id,
    role: member.role,
  };
  await db.$transaction(async (tx) => {
    await tx.memberPin.update({
      where: { memberId: member.id },
      data: { failedAttempts: 0, lockedUntil: null },
    });
    await tx.deviceElevation.upsert({
      where: { deviceId: principal.deviceId },
      create: {
        deviceId: principal.deviceId,
        memberId: member.id,
        expiresAt: fromInstant(expiresAt),
      },
      update: { memberId: member.id, expiresAt: fromInstant(expiresAt) },
    });
    await recordAudit(tx, {
      principal: elevated,
      action: "device.elevate",
      entity: "device",
      entityId: principal.deviceId,
      diff: { memberId: member.id, expiresAt: expiresAt.toString() },
    });
    await publishChange(tx, ["device"], [principal.deviceId]);
  });
  return { memberId: member.id, expiresAt };
}

/**
 * Ends a display's elevation: the lock button, or the display going idle.
 *
 * @param db - The database client.
 * @param principal - The display.
 * @throws ForbiddenError for anyone but a display.
 *
 * Side effects: deletes the display's `device_elevation` row, writes `audit_log`, and publishes a `device` notice.
 */
export async function endElevation(db: Db, principal: Principal): Promise<void> {
  if (principal.kind !== "device" && principal.kind !== "device-elevated") {
    throw new ForbiddenError("Only a display has an elevation to end.");
  }
  await db.$transaction(async (tx) => {
    const removed = await tx.deviceElevation.deleteMany({
      where: { deviceId: principal.deviceId },
    });
    if (removed.count === 0) return;
    await recordAudit(tx, {
      principal,
      action: "device.lock",
      entity: "device",
      entityId: principal.deviceId,
    });
    await publishChange(tx, ["device"], [principal.deviceId]);
  });
}
