// display-size.int.test.ts: the display rendition sized by the screens paired displays report, against a real database
// and data directory.

// A reported screen sizes the next photo's rendition; the size stays within 1920 and 3840 px; a revoked display no
// longer counts; a display reporting the same screen again writes nothing; and its record carries the screen.

import { DEFAULT_DISPLAY_PERMISSIONS } from "@app/shared";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getDb } from "../db";
import { deviceInclude, reportScreen, revokeDevice, toDevice } from "../devices";
import { ForbiddenError } from "../errors";
import { renderPhoto } from "../images/photo";
import type { Principal } from "../principal";
import { displayRenditionSize } from "./display-size";

const db = getDb();
const heicThread = new URL("../images/heic-thread.ts", import.meta.url);
let admin: Principal = { kind: "anonymous" };
let adminId = "";

/** Rendering an 8-megapixel photo takes a moment on a busy machine. */
const TIMEOUT = 30_000;

/**
 * Pairs a display.
 *
 * @param name - Its name.
 * @returns Its principal.
 */
async function pair(name: string): Promise<Principal & { kind: "device" }> {
  const device = await db.device.create({
    data: { name, pairedAt: new Date(), pairedByMemberId: adminId },
  });
  return { kind: "device", deviceId: device.id, permissions: DEFAULT_DISPLAY_PERMISSIONS };
}

beforeAll(async () => {
  await db.household.create({ data: { name: "Rivera", timezone: "Europe/London" } });
  const member = await db.member.create({ data: { name: "Alex", color: "coral", role: "admin" } });
  adminId = member.id;
  admin = { kind: "user", userId: "user-admin", memberId: member.id, role: "admin" };
});

afterAll(async () => {
  await db.$disconnect();
});

describe("displayRenditionSize", () => {
  it("PHO-2: is 1920 px until a display reports, and follows the largest one that isn't revoked", async () => {
    expect(await displayRenditionSize(db)).toBe(1920);
    const kitchen = await pair("Kitchen");
    // Paired but not yet reported, or reported smaller than the floor: still 1920.
    expect(await displayRenditionSize(db)).toBe(1920);
    await reportScreen(db, kitchen, { width: 1280, height: 800 });
    expect(await displayRenditionSize(db)).toBe(1920);

    const hall = await pair("Hall");
    // A portrait screen's long edge is its height.
    await reportScreen(db, hall, { width: 1440, height: 2560 });
    expect(await displayRenditionSize(db)).toBe(2560);

    const lounge = await pair("Lounge");
    await reportScreen(db, lounge, { width: 7680, height: 4320 });
    expect(await displayRenditionSize(db)).toBe(3840);

    await revokeDevice(db, admin, lounge.deviceId);
    expect(await displayRenditionSize(db)).toBe(2560);
    await revokeDevice(db, admin, hall.deviceId);
    expect(await displayRenditionSize(db)).toBe(1920);
  });

  it("PHO-2: writes nothing when a display reports the screen it reported before", async () => {
    const display = await pair("Study");
    await reportScreen(db, display, { width: 2560, height: 1440 });
    const before = await db.device.findUniqueOrThrow({ where: { id: display.deviceId } });
    await reportScreen(db, display, { width: 2560, height: 1440 });
    const after = await db.device.findUniqueOrThrow({ where: { id: display.deviceId } });
    expect(after.updatedAt).toEqual(before.updatedAt);
    await reportScreen(db, display, { width: 1440, height: 2560 });
    expect(
      await db.device.findUniqueOrThrow({
        where: { id: display.deviceId },
        select: { screenWidth: true, screenHeight: true },
      }),
    ).toEqual({ screenWidth: 1440, screenHeight: 2560 });
    await revokeDevice(db, admin, display.deviceId);
  });

  it("refuses a report from anyone but a display", async () => {
    await expect(reportScreen(db, admin, { width: 1920, height: 1080 })).rejects.toBeInstanceOf(
      ForbiddenError,
    );
  });
});

describe("the display rendition", () => {
  // The bug this guards against: a size worked out but not passed on, so every photo stays at 1920 px.
  it(
    "PHO-2: fits the largest reported screen's long edge, and only from the next photo after a revocation",
    async () => {
      // 4000×2000: larger than any size here, so the rendition's width is the size it was made at.
      const bytes = new Uint8Array(
        await sharp({
          create: { width: 4000, height: 2000, channels: 3, background: { r: 200, g: 120, b: 40 } },
        })
          .jpeg()
          .toBuffer(),
      );
      // Rendered as the Immich sync renders each photo: at the size the displays ask for now.
      const rendered = async () => {
        const { display } = await renderPhoto(bytes, {
          heicThread,
          timeZone: "UTC",
          displaySize: await displayRenditionSize(db),
        });
        return { width: display.width, height: display.height };
      };
      const display = await pair("Landing");
      await reportScreen(db, display, { width: 2560, height: 1440 });
      expect(await rendered()).toEqual({ width: 2560, height: 1280 });
      await revokeDevice(db, admin, display.deviceId);
      expect(await rendered()).toEqual({ width: 1920, height: 960 });
    },
    TIMEOUT,
  );
});

describe("a display's record", () => {
  // #1801: its layout editor in Settings previews at the screen it reported.
  it("DSP-2: carries the screen the display last reported, and none before it reports", async () => {
    const display = await pair("Porch");
    const record = async () =>
      toDevice(
        await db.device.findUniqueOrThrow({
          where: { id: display.deviceId },
          include: deviceInclude,
        }),
      );
    expect((await record()).screen).toBeNull();
    await reportScreen(db, display, { width: 1080, height: 1920 });
    expect((await record()).screen).toEqual({ width: 1080, height: 1920 });
  });
});
