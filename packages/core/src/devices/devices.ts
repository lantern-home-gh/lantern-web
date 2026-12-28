// devices.ts: paired displays: the device principal from its cookie (elevated while a PIN elevation is active), the
// admin's list, rename and settings, the screen each display reports, and revocation, effective on its next request.

import {
  APP_TOKEN_PREFIX,
  DEVICE_COOKIE_NAME,
  Temporal,
  nowInstant,
  deviceSettingsReadSchema,
  deviceSettingsSchema,
  mergeSettings,
  deviceViewSchema,
  displayLimit,
  type Device,
  type DeviceScreen,
  type DeviceUpdate,
  type Plan,
} from "@app/shared";
import { recordAudit } from "../audit";
import { publishChange } from "../changes/notify";
import { sha256Hex } from "../crypto";
import { getDb, type Db, type Tx } from "../db";
import { fromInstant, toInstant } from "../db/dates";
import { ForbiddenError, NotFoundError, ValidationFailedError } from "../errors";
import type { Prisma } from "../generated/prisma/client";
import { authorize } from "../permissions";
import { displayRenditionSize, renditionSizeFor } from "../photos/display-size";
import { getPlan } from "../plan";
import type { Principal } from "../principal";

/** The device cookie's name over HTTPS: `__Host-` makes it secure, host-only, and path `/`. */
export const SECURE_DEVICE_COOKIE_NAME = `__Host-${DEVICE_COOKIE_NAME}`;

/** How long after the last write `last_seen_at` is left alone, so a busy display doesn't write on every request. */
const LAST_SEEN_RESOLUTION = Temporal.Duration.from({ minutes: 1 });

/** A device row with its elevation, which every read of a device needs. */
export const deviceInclude = { elevation: true } as const satisfies Prisma.DeviceInclude;
export type DeviceRow = Prisma.DeviceGetPayload<{ include: typeof deviceInclude }>;

/**
 * The principal of a request carrying a display's token: in the device cookie, or as `Authorization: Bearer` for a
 * display that can't set the cookie, such as the browser demo's (SITE-6).
 *
 * @param headers - The request headers.
 * @param db - The database client; defaults to the shared one.
 * @returns The `device` principal with its no-PIN permissions, or `null` without a token, for an unknown token, or
 *   for a revoked device (revocation takes effect at once, since every request looks the token up).
 *
 * Side effects: updates `last_seen_at`, at most once a minute.
 */
export async function principalFromDevice(
  headers: Headers,
  db: () => Db = getDb,
): Promise<Principal | null> {
  const token =
    readDeviceCookie(headers.get("cookie")) ?? readDeviceBearer(headers.get("authorization"));
  if (token === null) return null;
  const row = await db().device.findUnique({
    where: { tokenHash: sha256Hex(token) },
    include: deviceInclude,
  });
  if (row === null) return null;
  if (row.revokedAt !== null) return null;
  const now = nowInstant();
  const seen = row.lastSeenAt === null ? null : toInstant(row.lastSeenAt);
  if (seen === null || Temporal.Instant.compare(seen.add(LAST_SEEN_RESOLUTION), now) < 0) {
    await db().device.update({ where: { id: row.id }, data: { lastSeenAt: fromInstant(now) } });
  }
  // A display beyond the plan's (HOST-1) resolves, so it can show why it does nothing, but every check refuses it.
  const over = (await overPlanDevices(db())).has(row.id) ? ({ overPlan: true } as const) : {};
  // An active elevation lends the member's role (DSP-4); a member deactivated meanwhile lends nothing.
  const elevation = activeElevation(row, now);
  if (elevation !== null) {
    const member = await db().member.findUnique({
      where: { id: elevation.memberId },
      select: { role: true, active: true },
    });
    if (member?.active === true) {
      return {
        kind: "device-elevated",
        deviceId: row.id,
        memberId: elevation.memberId,
        role: member.role,
        ...over,
      };
    }
  }
  return {
    kind: "device",
    deviceId: row.id,
    permissions: toDevice(row).settings.permissions,
    ...over,
  };
}

/**
 * The displays beyond the household's plan (HOST-1): on free, every unrevoked display but the one paired first, so a
 * move from Full keeps the oldest working. Revoking one brings the next in at once.
 *
 * @param db - The client or transaction.
 * @param plan - The plan; defaults to the instance's.
 * @returns Their ids; none on a plan without a limit, which costs no query.
 */
export async function overPlanDevices(
  db: Db | Tx,
  plan: Plan = getPlan(),
): Promise<ReadonlySet<string>> {
  const limit = displayLimit(plan);
  if (limit === null) return new Set();
  const rows = await db.device.findMany({
    where: { revokedAt: null },
    orderBy: [{ pairedAt: "asc" }, { id: "asc" }],
    select: { id: true },
  });
  return new Set(rows.slice(limit).map((row) => row.id));
}

/**
 * A device's elevation while it lasts.
 *
 * @param row - The device with its elevation.
 * @param now - The current instant.
 * @returns The elevation, or `null` when there is none or it has expired.
 */
export function activeElevation(
  row: DeviceRow,
  now: Temporal.Instant,
): { memberId: string; expiresAt: Temporal.Instant } | null {
  if (row.elevation === null) return null;
  const expiresAt = toInstant(row.elevation.expiresAt);
  if (Temporal.Instant.compare(expiresAt, now) <= 0) return null;
  return { memberId: row.elevation.memberId, expiresAt };
}

/**
 * The device token in a cookie header, under either name.
 *
 * @param cookie - The `Cookie` header.
 * @returns The token, or `null`.
 */
export function readDeviceCookie(cookie: string | null): string | null {
  if (cookie === null) return null;
  for (const part of cookie.split(";")) {
    const [name, ...rest] = part.trim().split("=");
    if (name === SECURE_DEVICE_COOKIE_NAME || name === DEVICE_COOKIE_NAME) {
      const value = rest.join("=");
      if (value !== "") return value;
    }
  }
  return null;
}

/**
 * A display's token sent as `Authorization: Bearer`. The mobile app's tokens are bearers too, so one with their prefix
 * is left to the app token resolver, which comes after this one; a display's token has no prefix.
 *
 * @param authorization - The `Authorization` header.
 * @returns The token, or `null` for none, another scheme, or an app token.
 */
export function readDeviceBearer(authorization: string | null): string | null {
  const match = /^Bearer\s+(\S+)$/i.exec(authorization?.trim() ?? "");
  const token = match?.[1];
  if (token === undefined || token.startsWith(APP_TOKEN_PREFIX)) return null;
  return token;
}

/**
 * The `Set-Cookie` value that gives a display its credential: httpOnly, host-only, ten years, `SameSite=Lax`.
 *
 * @param token - The token.
 * @param secure - Whether the app is served over HTTPS; the `__Host-` prefix needs it.
 * @returns The header value.
 */
export function deviceCookie(token: string, secure: boolean): string {
  const name = secure ? SECURE_DEVICE_COOKIE_NAME : DEVICE_COOKIE_NAME;
  const tenYears = 10 * 365 * 24 * 60 * 60;
  return `${name}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${String(tenYears)}${secure ? "; Secure" : ""}`;
}

/**
 * The `Set-Cookie` value that removes the credential from a display.
 *
 * @param secure - Whether the app is served over HTTPS.
 * @returns The header value.
 */
export function clearDeviceCookie(secure: boolean): string {
  const name = secure ? SECURE_DEVICE_COOKIE_NAME : DEVICE_COOKIE_NAME;
  return `${name}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure ? "; Secure" : ""}`;
}

/**
 * Every paired display, revoked ones included, newest first.
 *
 * @param db - The database client.
 * @param principal - Who asks; admins only.
 * @returns The devices.
 * @throws ForbiddenError `admin_only`.
 */
export async function listDevices(db: Db, principal: Principal): Promise<Device[]> {
  authorize(principal, "settings.manage");
  const rows = await db.device.findMany({ orderBy: { pairedAt: "desc" }, include: deviceInclude });
  const over = await overPlanDevices(db);
  return rows.map((row) => toDevice(row, nowInstant(), over.has(row.id)));
}

/**
 * One device, for an admin, or for the display itself.
 *
 * @param db - The database client.
 * @param principal - Who asks: an admin, or the device with this id.
 * @param id - The device's id.
 * @returns The device.
 * @throws ForbiddenError for anyone else; NotFoundError for an unknown id.
 */
export async function getDevice(db: Db, principal: Principal, id: string): Promise<Device> {
  const itself =
    principal.kind === "device" || principal.kind === "device-elevated"
      ? principal.deviceId === id
      : false;
  if (!itself) authorize(principal, "settings.manage");
  return toDevice(await findDevice(db, id), nowInstant(), (await overPlanDevices(db)).has(id));
}

/**
 * Renames a display or changes its settings (DSP-2).
 *
 * @param db - The database client.
 * @param principal - Who asks; admins only.
 * @param id - The device's id.
 * @param patch - The fields to change.
 * @returns The device.
 * @throws ForbiddenError `admin_only`; NotFoundError.
 *
 * Side effects: writes `device` and `audit_log`; publishes a `device` change notice, which the display's stream
 * turns into a settings reload, and with new settings a `dashboard` one, since they hold its Home's arrangement.
 */
export async function updateDevice(
  db: Db,
  principal: Principal,
  id: string,
  patch: DeviceUpdate,
): Promise<Device> {
  authorize(principal, "settings.manage");
  return db.$transaction(async (tx) => {
    const current = await findDevice(tx, id);
    let settings: Record<string, unknown> | undefined;
    if (patch.settings !== undefined) {
      // Merged over what's stored, nested fields too, rather than replacing the column: an older client's body lacks
      // the fields added since, and replacing it reset them (#1351). The result is checked whole.
      await tx.$queryRaw`SELECT "id" FROM "device" WHERE "id" = ${id}::uuid FOR UPDATE`;
      const stored = await tx.device.findUniqueOrThrow({
        where: { id },
        select: { settings: true },
      });
      settings = mergeSettings(
        typeof stored.settings === "object" &&
          stored.settings !== null &&
          !Array.isArray(stored.settings)
          ? stored.settings
          : {},
        patch.settings,
      );
      const checked = deviceSettingsSchema.safeParse(settings);
      if (!checked.success) {
        throw new ValidationFailedError(
          `The display's settings don't read: ${checked.error.issues[0]?.message ?? ""}`,
          "invalid_settings",
        );
      }
    }
    const row = await tx.device.update({
      where: { id },
      data: {
        ...(patch.name === undefined ? {} : { name: patch.name }),
        ...(patch.orientation === undefined ? {} : { orientation: patch.orientation }),
        ...(patch.defaultView === undefined ? {} : { defaultView: patch.defaultView }),
        ...(settings === undefined ? {} : { settings: settings as Prisma.InputJsonObject }),
      },
      include: deviceInclude,
    });
    await recordAudit(tx, {
      principal,
      action: "device.update",
      entity: "device",
      entityId: id,
      diff: { fields: Object.keys(patch), name: current.name },
    });
    await publishChange(tx, patch.settings === undefined ? ["device"] : ["device", "dashboard"], [
      id,
    ]);
    return toDevice(row);
  });
}

/**
 * Records the calling display's screen size, which it reports each time it loads; the largest unrevoked display's
 * sizes the photo renditions (`displayRenditionSize`). A screen larger than any before brings the next Immich sync
 * forward, which makes the photos cut to the old size larger (#664), unless the sync is backing off after failures.
 * Not audited: it is the display describing itself, not anyone changing a setting.
 *
 * @param db - The database client.
 * @param principal - Who reports: a display, elevated or not.
 * @param screen - The screen in device pixels, already within the schema's bounds.
 * @throws ForbiddenError for anyone but a display.
 *
 * Side effects: updates `screen_width` and `screen_height` when they changed, with no notice, since no reader shows
 * them; for a larger size, sets `immich_server.next_sync_at` to now and publishes an `immich` notice.
 */
export async function reportScreen(
  db: Db,
  principal: Principal,
  screen: DeviceScreen,
): Promise<void> {
  if (principal.kind !== "device" && principal.kind !== "device-elevated") {
    throw new ForbiddenError("Only a display reports its screen.");
  }
  const { deviceId } = principal;
  await db.$transaction(async (tx) => {
    const before = await displayRenditionSize(tx);
    // Conditional, so a display that reloads on the same screen doesn't write each time. The CHECK sets both or
    // neither, so a null width means nothing reported yet (spelled out, since SQL's `<>` never matches a null).
    const { count } = await tx.device.updateMany({
      where: {
        id: deviceId,
        OR: [
          { screenWidth: null },
          { screenWidth: { not: screen.width } },
          { screenHeight: { not: screen.height } },
        ],
      },
      data: { screenWidth: screen.width, screenHeight: screen.height },
    });
    const raised = renditionSizeFor([{ screenWidth: screen.width, screenHeight: screen.height }]);
    if (count === 0 || raised <= before) return;
    const now = fromInstant(nowInstant());
    const moved = await tx.immichServer.updateMany({
      where: { singleton: true, failures: 0, nextSyncAt: { gt: now } },
      data: { nextSyncAt: now },
    });
    // Settings shows Syncing… while a sync is due.
    if (moved.count > 0) await publishChange(tx, ["immich"]);
  });
}

/**
 * Revokes a display's credential (DSP-1): its next request is anonymous, and its stream closes with `revoked`.
 *
 * @param db - The database client.
 * @param principal - Who asks; admins only.
 * @param id - The device's id.
 * @throws ForbiddenError `admin_only`; NotFoundError for an unknown or already revoked device.
 *
 * Side effects: sets `revoked_at`, deletes a pending pairing code, writes `audit_log`, publishes a `device` notice.
 */
export async function revokeDevice(db: Db, principal: Principal, id: string): Promise<void> {
  authorize(principal, "settings.manage");
  await db.$transaction(async (tx) => {
    const current = await findDevice(tx, id);
    if (current.revokedAt !== null) throw new NotFoundError("This display is already revoked.");
    await tx.device.update({
      where: { id },
      data: { revokedAt: fromInstant(nowInstant()) },
    });
    await tx.pairingCode.deleteMany({ where: { deviceId: id } });
    await recordAudit(tx, {
      principal,
      action: "device.revoke",
      entity: "device",
      entityId: id,
      diff: { name: current.name },
    });
    await publishChange(tx, ["device"], [id]);
  });
}

/**
 * A device row as the API shows it; the settings JSON is validated and filled with defaults.
 *
 * @param row - The row.
 * @param now - The current instant, which decides whether the elevation still counts.
 * @param overPlan - Whether it's beyond the household's plan's displays (HOST-1, {@link overPlanDevices}).
 * @returns The device.
 */
export function toDevice(
  row: DeviceRow,
  now: Temporal.Instant = nowInstant(),
  overPlan = false,
): Device {
  const settings = deviceSettingsReadSchema.safeParse(row.settings);
  return {
    elevation: activeElevation(row, now),
    id: row.id,
    name: row.name,
    orientation: row.orientation,
    defaultView: deviceViewSchema.catch("week").parse(row.defaultView),
    pairedAt: toInstant(row.pairedAt),
    lastSeenAt: row.lastSeenAt === null ? null : toInstant(row.lastSeenAt),
    revokedAt: row.revokedAt === null ? null : toInstant(row.revokedAt),
    settings: settings.success ? settings.data : deviceSettingsSchema.parse({}),
    overPlan,
    screen:
      row.screenWidth === null || row.screenHeight === null
        ? null
        : { width: row.screenWidth, height: row.screenHeight },
  };
}

/**
 * A device row.
 *
 * @param db - The client or transaction.
 * @param id - The device's id.
 * @returns The row.
 * @throws NotFoundError.
 */
async function findDevice(db: Db | Tx, id: string) {
  const row = await db.device.findUnique({ where: { id }, include: deviceInclude });
  if (row === null) throw new NotFoundError("There is no such display.");
  return row;
}
