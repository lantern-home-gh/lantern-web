// route.int.test.ts: PUT /api/v1/devices/current/screen, a display reporting its screen's size when it loads.

// The display's own cookie records it on its row (204); a size outside the bounds is 400; a person in the app is 403,
// nobody 401, and a revoked display 401, so its old cookie can't size photos.

process.env.APP_BASE_URL = "http://localhost:3000";
process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";

import { getDb, sha256Hex } from "@app/core";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { PUT } from "./route";
import { call, seedHousehold, type Seed } from "../../test-support";

vi.mock("@/server/principal", () => import("../../test-support"));

const db = getDb();
const TOKEN = "e".repeat(64);
const COOKIE = { cookie: `lantern.device=${TOKEN}` };
const PATH = "/api/v1/devices/current/screen";
let seed: Seed;
let id = "";

/**
 * The display's stored screen.
 *
 * @returns Its width and height.
 */
const stored = () =>
  db.device.findUniqueOrThrow({
    where: { id },
    select: { screenWidth: true, screenHeight: true },
  });

beforeAll(async () => {
  seed = await seedHousehold();
  id = (
    await db.device.create({
      data: {
        name: "Kitchen",
        pairedAt: new Date(),
        pairedByMemberId: seed.ids.admin,
        tokenHash: sha256Hex(TOKEN),
      },
    })
  ).id;
});

afterAll(async () => {
  await db.$disconnect();
});

describe("PUT /api/v1/devices/current/screen", () => {
  it("PHO-2: records the display's screen in device pixels", async () => {
    const response = await call(PUT, "PUT", PATH, {
      body: { width: 2560, height: 1440 },
      headers: COOKIE,
    });
    expect(response.status).toBe(204);
    expect(await stored()).toEqual({ screenWidth: 2560, screenHeight: 1440 });
  });

  it("refuses a size outside the bounds", async () => {
    for (const body of [
      { width: 0, height: 1080 },
      { width: 1920, height: 16_385 },
      { width: 1920.5, height: 1080 },
      { width: 1920 },
    ]) {
      expect((await call(PUT, "PUT", PATH, { body, headers: COOKIE })).status).toBe(400);
    }
    expect(await stored()).toEqual({ screenWidth: 2560, screenHeight: 1440 });
  });

  it("is a display's own: a person is 403, nobody 401", async () => {
    const body = { width: 7680, height: 4320 };
    const asAdmin = await call(PUT, "PUT", PATH, { body, principal: seed.admin });
    expect(asAdmin.status).toBe(403);
    expect((await call(PUT, "PUT", PATH, { body })).status).toBe(401);
    expect(await stored()).toEqual({ screenWidth: 2560, screenHeight: 1440 });
  });

  it("PHO-2: refuses a revoked display", async () => {
    await db.device.update({ where: { id }, data: { revokedAt: new Date() } });
    const response = await call(PUT, "PUT", PATH, {
      body: { width: 7680, height: 4320 },
      headers: COOKIE,
    });
    expect(response.status).toBe(401);
    expect(await stored()).toEqual({ screenWidth: 2560, screenHeight: 1440 });
  });
});
