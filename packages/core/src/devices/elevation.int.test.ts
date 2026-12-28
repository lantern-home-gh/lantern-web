// elevation.int.test.ts: a display's PIN elevation with an injected clock: elevating, lockouts, rate limits, and what
// an elevated adult or admin may reach.

// A correct PIN elevates the display (its principal carries the member's role) until the household's elevation time
// passes; five wrong PINs lock the member on every display for five minutes; a display is rate-limited on its own; a
// child can't elevate; an elevated adult still can't reach admin-only settings while an elevated admin can; the lock
// ends it.

process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";

import { Temporal, nowInstant } from "@app/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sha256Hex } from "../crypto";
import { getDb } from "../db";
import { fromInstant } from "../db/dates";
import { hashPin } from "../members/pin";
import { can, authorize } from "../permissions";
import type { Principal } from "../principal";
import { principalFromDevice } from "./devices";
import { AttemptLimiter, elevateDevice, endElevation } from "./elevation";

const db = getDb();
const T0 = Temporal.Instant.from("2031-05-01T10:00:00Z");
const ids = { admin: "", adult: "", child: "", displayA: "", displayB: "" };
const tokens = { a: "a".repeat(64), b: "b".repeat(64) };

/**
 * The principal a display's cookie resolves to at an instant.
 *
 * @param token - The display's token.
 * @returns The principal.
 */
async function principalOf(token: string): Promise<Principal | null> {
  return principalFromDevice(new Headers({ cookie: `lantern.device=${token}` }), () => db);
}

/**
 * A device principal.
 *
 * @param deviceId - The display.
 * @returns The principal, without elevation.
 */
function display(deviceId: string): Principal {
  return { kind: "device", deviceId, permissions: { editEvents: false, editLists: true } };
}

beforeAll(async () => {
  await db.household.create({
    data: {
      name: "The Does",
      timezone: "Europe/London",
      locale: "en-GB",
      settings: { elevationMinutes: 3 },
    },
  });
  const admin = await db.member.create({
    data: {
      name: "Jo",
      color: "coral",
      role: "admin",
      pin: { create: { pinHash: await hashPin("2468") } },
    },
  });
  const adult = await db.member.create({
    data: {
      name: "Sam",
      color: "mint",
      role: "adult",
      pin: { create: { pinHash: await hashPin("1357") } },
    },
  });
  const child = await db.member.create({
    data: { name: "Kit", color: "sky", role: "child", sortOrder: 2 },
  });
  const pairedAt = fromInstant(T0);
  const a = await db.device.create({
    data: { name: "Kitchen", pairedAt, pairedByMemberId: admin.id, tokenHash: sha256Hex(tokens.a) },
  });
  const b = await db.device.create({
    data: { name: "Hall", pairedAt, pairedByMemberId: admin.id, tokenHash: sha256Hex(tokens.b) },
  });
  Object.assign(ids, {
    admin: admin.id,
    adult: adult.id,
    child: child.id,
    displayA: a.id,
    displayB: b.id,
  });
});

afterAll(async () => {
  await db.$disconnect();
});

describe("elevateDevice", () => {
  it("elevates with the right PIN for the household's minutes, and the lock ends it", async () => {
    const elevation = await elevateDevice(
      db,
      display(ids.displayA),
      { memberId: ids.adult, pin: "1357" },
      { now: T0 },
    );
    expect(elevation).toEqual({ memberId: ids.adult, expiresAt: T0.add({ minutes: 3 }) });
    const principal = await principalOf(tokens.a);
    expect(principal).toEqual({
      kind: "device-elevated",
      deviceId: ids.displayA,
      memberId: ids.adult,
      role: "adult",
    });
    // The elevated adult may write events but not settings; an elevated admin may do both.
    if (principal === null) throw new Error("no principal");
    expect(can(principal, "events.write")).toBe(true);
    expect(() => {
      authorize(principal, "settings.manage");
    }).toThrow(/admin/);
    const asAdmin: Principal = {
      kind: "device-elevated",
      deviceId: ids.displayA,
      memberId: ids.admin,
      role: "admin",
    };
    expect(can(asAdmin, "settings.manage")).toBe(true);
    expect(
      (
        await db.auditLog.findFirst({
          where: { action: "device.elevate" },
          orderBy: { createdAt: "desc" },
        })
      )?.memberId,
    ).toBe(ids.adult);

    await endElevation(db, principal);
    expect((await principalOf(tokens.a))?.kind).toBe("device");
    expect(await db.auditLog.count({ where: { action: "device.lock" } })).toBe(1);
  });

  it("expires: a stored elevation past its time resolves to a plain device", async () => {
    await elevateDevice(
      db,
      display(ids.displayA),
      { memberId: ids.adult, pin: "1357" },
      { now: T0 },
    );
    await db.deviceElevation.update({
      where: { deviceId: ids.displayA },
      data: { expiresAt: fromInstant(nowInstant().subtract({ seconds: 1 })) },
    });
    expect((await principalOf(tokens.a))?.kind).toBe("device");
  });

  it("refuses a child, an unknown member, and a person", async () => {
    await expect(
      elevateDevice(db, display(ids.displayA), { memberId: ids.child, pin: "0000" }, { now: T0 }),
    ).rejects.toMatchObject({ code: "pin_not_allowed" });
    await expect(
      elevateDevice(
        db,
        display(ids.displayA),
        { memberId: "00000000-0000-7000-8000-000000000000", pin: "0000" },
        { now: T0 },
      ),
    ).rejects.toMatchObject({ code: "pin_not_allowed" });
    await expect(
      elevateDevice(
        db,
        { kind: "user", userId: "u", memberId: ids.admin, role: "admin" },
        { memberId: ids.admin, pin: "2468" },
        { now: T0 },
      ),
    ).rejects.toThrow(/display/);
  });

  it("locks a member for five minutes after five wrong PINs, on every display, then unlocks", async () => {
    for (let attempt = 0; attempt < 4; attempt += 1) {
      await expect(
        elevateDevice(db, display(ids.displayA), { memberId: ids.admin, pin: "0000" }, { now: T0 }),
      ).rejects.toMatchObject({ code: "wrong_pin" });
    }
    expect(
      (await db.memberPin.findUniqueOrThrow({ where: { memberId: ids.admin } })).failedAttempts,
    ).toBe(4);
    await expect(
      elevateDevice(db, display(ids.displayA), { memberId: ids.admin, pin: "0000" }, { now: T0 }),
    ).rejects.toMatchObject({ code: "wrong_pin" });
    // Locked now, even with the right PIN, and on the other display too; the adult is unaffected.
    await expect(
      elevateDevice(db, display(ids.displayA), { memberId: ids.admin, pin: "2468" }, { now: T0 }),
    ).rejects.toMatchObject({ code: "pin_locked" });
    await expect(
      elevateDevice(db, display(ids.displayB), { memberId: ids.admin, pin: "2468" }, { now: T0 }),
    ).rejects.toMatchObject({ code: "pin_locked" });
    await expect(
      elevateDevice(db, display(ids.displayB), { memberId: ids.adult, pin: "1357" }, { now: T0 }),
    ).resolves.toMatchObject({ memberId: ids.adult });
    // Five minutes on, the admin is back in, and the counters are clear.
    const later = T0.add({ minutes: 5, seconds: 1 });
    await expect(
      elevateDevice(
        db,
        display(ids.displayB),
        { memberId: ids.admin, pin: "2468" },
        { now: later },
      ),
    ).resolves.toMatchObject({ memberId: ids.admin, expiresAt: later.add({ minutes: 3 }) });
    expect(await db.memberPin.findUniqueOrThrow({ where: { memberId: ids.admin } })).toMatchObject({
      failedAttempts: 0,
      lockedUntil: null,
    });
  });

  it("rate-limits a display on its own, whatever the member", async () => {
    const limiter = new AttemptLimiter(3, 60);
    for (let attempt = 0; attempt < 3; attempt += 1) {
      await elevateDevice(
        db,
        display(ids.displayB),
        { memberId: ids.adult, pin: "1357" },
        { now: T0.add({ seconds: attempt }), limiter },
      );
    }
    await expect(
      elevateDevice(
        db,
        display(ids.displayB),
        { memberId: ids.admin, pin: "2468" },
        { now: T0.add({ seconds: 3 }), limiter },
      ),
    ).rejects.toMatchObject({ code: "rate_limited" });
    // The other display has its own count, and the window slides.
    await expect(
      elevateDevice(
        db,
        display(ids.displayA),
        { memberId: ids.admin, pin: "2468" },
        { now: T0.add({ seconds: 3 }), limiter },
      ),
    ).resolves.toMatchObject({ memberId: ids.admin });
    await expect(
      elevateDevice(
        db,
        display(ids.displayB),
        { memberId: ids.admin, pin: "2468" },
        { now: T0.add({ seconds: 61 }), limiter },
      ),
    ).resolves.toMatchObject({ memberId: ids.admin });
  });

  // Each wrong PIN wrote back a count it read before scrypt finished, so a burst all wrote the same number and the
  // lockout came after about fifty guesses rather than five (#1354).
  it("locks the member when ten wrong PINs arrive at once, across displays, letting at most five be checked", async () => {
    const now = T0.add({ hours: 24 });
    const limiter = new AttemptLimiter(100, 60);
    const outcomes = await Promise.allSettled(
      Array.from({ length: 10 }, (_, index) =>
        elevateDevice(
          db,
          display(index % 2 === 0 ? ids.displayA : ids.displayB),
          { memberId: ids.adult, pin: "0000" },
          { now, limiter },
        ),
      ),
    );
    const codes = outcomes.map((outcome) =>
      outcome.status === "rejected" ? (outcome.reason as { code?: string }).code : "elevated",
    );
    expect(codes.filter((code) => code === "wrong_pin")).toHaveLength(5);
    expect(codes.filter((code) => code === "pin_locked")).toHaveLength(5);
    await expect(
      elevateDevice(
        db,
        display(ids.displayA),
        { memberId: ids.adult, pin: "1357" },
        { now, limiter },
      ),
    ).rejects.toMatchObject({ code: "pin_locked" });
    expect(
      (await db.memberPin.findUniqueOrThrow({ where: { memberId: ids.adult } })).lockedUntil,
    ).not.toBeNull();
  });
});
