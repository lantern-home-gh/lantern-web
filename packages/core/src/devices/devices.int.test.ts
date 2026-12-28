// devices.int.test.ts: pairing end to end in the database: a code is made and polled with its nonce; the wrong nonce is
// refused; a non-admin can't approve; after approval the display gets its token once and the code is gone.

// The token resolves to a device principal, from the cookie or as a bearer; revocation rejects it at once; expired codes are refused and purged; the
// default view follows the viewport width, and a display from the Google TV app starts in No touch.

import { nowInstant, type ChangeNotice } from "@app/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { ChangeListener } from "../changes/listener";
import { sha256Hex } from "../crypto";
import { getDb } from "../db";
import { fromInstant } from "../db/dates";
import { ForbiddenError, NotFoundError } from "../errors";
import { createLogger } from "../logger";
import type { Principal } from "../principal";
import { listDevices, principalFromDevice, revokeDevice } from "./devices";
import {
  approvePairingCode,
  createPairingCode,
  pollPairingCode,
  purgeExpiredCodes,
} from "./pairing";

const db = getDb();
const NONCE = "n".repeat(40);
const notices: ChangeNotice[] = [];
let listener: ChangeListener;
let admin: Principal;
let adult: Principal;

beforeAll(async () => {
  await db.household.create({ data: { name: "The Does", timezone: "UTC", locale: "en" } });
  const jo = await db.member.create({
    data: { name: "Jo", color: "coral", role: "admin", sortOrder: 0 },
  });
  const sam = await db.member.create({
    data: { name: "Sam", color: "mint", role: "adult", sortOrder: 1 },
  });
  admin = { kind: "user", userId: "u-jo", memberId: jo.id, role: "admin" };
  adult = { kind: "user", userId: "u-sam", memberId: sam.id, role: "adult" };
  listener = new ChangeListener({
    connectionString: process.env.DATABASE_URL ?? "",
    logger: createLogger("devices-test"),
  });
  listener.subscribe({ onChange: (notice) => notices.push(notice), onReset: () => undefined });
  await listener.start();
});

afterAll(async () => {
  await listener.stop();
  await db.$disconnect();
});

/**
 * Request headers carrying a device cookie.
 *
 * @param token - The token.
 * @returns The headers.
 */
function withCookie(token: string): Headers {
  return new Headers({ cookie: `lantern.device=${token}` });
}

/**
 * Request headers carrying a token as `Authorization: Bearer`.
 *
 * @param token - The token.
 * @returns The headers.
 */
function asBearer(token: string): Headers {
  return new Headers({ authorization: `Bearer ${token}` });
}

describe("pairing", () => {
  it("pairs a narrow display: code, wrong nonce refused, adult refused, approval, token once, principal", async () => {
    const { code, expiresAt } = await createPairingCode(db, { nonce: NONCE, viewportWidth: 1280 });
    expect(code).toMatch(/^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{6}$/);
    expect(expiresAt.since(nowInstant()).total("minutes")).toBeGreaterThan(9);

    expect(await pollPairingCode(db, code, NONCE)).toEqual({ status: "pending" });
    await expect(pollPairingCode(db, code, "x".repeat(40))).rejects.toThrow(ForbiddenError);
    await expect(approvePairingCode(db, adult, code, { name: "Kitchen" })).rejects.toThrow(
      ForbiddenError,
    );
    const display: Principal = {
      kind: "device",
      deviceId: "other",
      permissions: { editEvents: true, editLists: true },
    };
    await expect(approvePairingCode(db, display, code, { name: "Kitchen" })).rejects.toThrow(
      ForbiddenError,
    );

    const device = await approvePairingCode(db, admin, code, { name: "Kitchen" });
    expect(device).toMatchObject({ name: "Kitchen", defaultView: "schedule", revokedAt: null });
    await expect(approvePairingCode(db, admin, code, { name: "Again" })).rejects.toThrow(
      NotFoundError,
    );

    const result = await pollPairingCode(db, code, NONCE);
    if (result.status !== "approved") throw new Error("Expected approval.");
    expect(result.device.id).toBe(device.id);
    expect(result.token).toMatch(/^[0-9a-f]{64}$/);
    // The token is gone with the code: a second poll can't fetch it again.
    await expect(pollPairingCode(db, code, NONCE)).rejects.toThrow(NotFoundError);
    const row = await db.device.findUniqueOrThrow({ where: { id: device.id } });
    expect(row.tokenHash).toBe(sha256Hex(result.token));

    const principal = await principalFromDevice(withCookie(result.token), () => db);
    expect(principal).toEqual({
      kind: "device",
      deviceId: device.id,
      permissions: { editEvents: true, editLists: true },
    });
    expect(await principalFromDevice(withCookie("not-a-token"), () => db)).toBeNull();
    expect(await principalFromDevice(new Headers(), () => db)).toBeNull();
    // SITE-6: the same token as a bearer, for a display that can't set the cookie, resolves the same way; an app
    // token never resolves as a display, since its resolver comes after this one.
    expect(await principalFromDevice(asBearer(result.token), () => db)).toEqual(principal);
    expect(await principalFromDevice(asBearer("lantern_app_anything"), () => db)).toBeNull();
    expect(await principalFromDevice(asBearer("not-a-token"), () => db)).toBeNull();

    // Revoked: the same cookie resolves to nobody on the very next request, and the notice names the device.
    const before = notices.length;
    await revokeDevice(db, admin, device.id);
    expect(await principalFromDevice(withCookie(result.token), () => db)).toBeNull();
    expect(await principalFromDevice(asBearer(result.token), () => db)).toBeNull();
    await expect(revokeDevice(db, admin, device.id)).rejects.toThrow(NotFoundError);
    // Waited for: the notice comes through Postgres's LISTEN, which a busy runner delivers late (#681).
    await vi.waitFor(
      () => {
        expect(notices.slice(before)).toContainEqual({ entities: ["device"], ids: [device.id] });
      },
      { timeout: 5_000 },
    );
    expect((await listDevices(db, admin)).map((d) => [d.name, d.revokedAt !== null])).toEqual([
      ["Kitchen", true],
    ]);
    await expect(listDevices(db, adult)).rejects.toThrow(ForbiddenError);
  });

  it("gives a wide display the week view", async () => {
    const { code } = await createPairingCode(db, { nonce: NONCE, viewportWidth: 1920 });
    const device = await approvePairingCode(db, admin, code, { name: "Hall" });
    expect(device.defaultView).toBe("week");
  });

  // The user agent is an anonymous request's own word, so nothing of it is kept but a yes or no, and all a yes does is
  // turn No touch on: the display's permissions are any other's.
  it("DSP-11: starts a display from the Google TV app in No touch, and no other", async () => {
    const chrome = "Mozilla/5.0 (Linux; Android 14; Chromecast; wv) Chrome/143.0.0.0 Safari/537.36";
    const pair = async (name: string, userAgent: string | null) => {
      const { code } = await createPairingCode(
        db,
        { nonce: NONCE, viewportWidth: 1920 },
        userAgent,
      );
      const { tvApp } = await db.pairingCode.findUniqueOrThrow({ where: { code } });
      const { id, settings } = await approvePairingCode(db, admin, code, { name });
      const stored = await db.device.findUniqueOrThrow({ where: { id } });
      return { tvApp, settings, stored: stored.settings };
    };

    const browser = await pair("Tablet", chrome);
    expect(browser.tvApp).toBe(false);
    expect(browser.stored).toEqual({});
    expect(browser.settings.noTouch).toBe(false);
    expect(await pair("Unnamed", null)).toEqual(browser);

    const tv = await pair("Living room TV", `${chrome} LanternDisplay/1.0`);
    expect(tv.tvApp).toBe(true);
    expect(tv.stored).toEqual({ noTouch: true });
    expect(tv.settings).toEqual({ ...browser.settings, noTouch: true });
  });

  it("refuses an expired code and purges it", async () => {
    const { code } = await createPairingCode(db, { nonce: NONCE });
    await db.pairingCode.update({
      where: { code },
      data: { expiresAt: fromInstant(nowInstant().subtract({ minutes: 1 })) },
    });
    await expect(pollPairingCode(db, code, NONCE)).rejects.toThrow(NotFoundError);
    await expect(approvePairingCode(db, admin, code, { name: "Late" })).rejects.toThrow(
      NotFoundError,
    );
    expect(await purgeExpiredCodes(db)).toBe(1);
    expect(await db.pairingCode.findUnique({ where: { code } })).toBeNull();
  });
});
