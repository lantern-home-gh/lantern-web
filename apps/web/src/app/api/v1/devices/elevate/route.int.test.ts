// route.int.test.ts: POST and DELETE /api/v1/devices/elevate.

// 401 without credentials, 403 for a person, a wrong PIN refused, the right one answering the elevation that GET
// /devices/current then shows and the device principal carries, and DELETE ending it.

process.env.APP_BASE_URL = "http://localhost:3000";
process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";

import { getDb, sha256Hex } from "@app/core";
import { Temporal, nowInstant, deviceElevationSchema, deviceSchema } from "@app/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { DELETE, POST } from "./route";
import { GET as GET_CURRENT } from "../current/route";
import { call, seedHousehold, type Seed } from "../test-support";

vi.mock("@/server/principal", () => import("../test-support"));

const db = getDb();
const TOKEN = "c".repeat(64);
let seed: Seed;

/**
 * A request as the paired display, through its cookie.
 *
 * @param handler - The route.
 * @param method - The method.
 * @param path - The path.
 * @param body - The body, if any.
 * @returns The response.
 */
function asDisplay(
  handler: Parameters<typeof call>[0],
  method: string,
  path: string,
  body?: unknown,
): Promise<Response> {
  return call(handler, method, path, { body, headers: { cookie: `lantern.device=${TOKEN}` } });
}

beforeAll(async () => {
  seed = await seedHousehold();
  await db.device.create({
    data: {
      name: "Kitchen",
      pairedAt: new Date(),
      pairedByMemberId: seed.ids.admin,
      tokenHash: sha256Hex(TOKEN),
    },
  });
});

afterAll(async () => {
  await db.$disconnect();
});

describe("POST and DELETE /api/v1/devices/elevate", () => {
  it("refuses anonymous callers and people", async () => {
    const body = { memberId: seed.ids.admin, pin: "2468" };
    expect((await call(POST, "POST", "/api/v1/devices/elevate", { body })).status).toBe(401);
    expect(
      (await call(POST, "POST", "/api/v1/devices/elevate", { body, principal: seed.admin })).status,
    ).toBe(403);
    expect(
      (await call(DELETE, "DELETE", "/api/v1/devices/elevate", { principal: seed.adult })).status,
    ).toBe(403);
  });

  it("elevates the display with the right PIN, shows it on the device record, and ends it", async () => {
    const wrong = await asDisplay(POST, "POST", "/api/v1/devices/elevate", {
      memberId: seed.ids.admin,
      pin: "0000",
    });
    expect(wrong.status).toBe(403);
    expect(((await wrong.json()) as { code: string }).code).toBe("wrong_pin");

    const response = await asDisplay(POST, "POST", "/api/v1/devices/elevate", {
      memberId: seed.ids.admin,
      pin: "2468",
    });
    expect(response.status).toBe(200);
    const elevation = deviceElevationSchema.parse(await response.json());
    expect(elevation.memberId).toBe(seed.ids.admin);
    expect(Temporal.Instant.compare(elevation.expiresAt, nowInstant())).toBeGreaterThan(0);

    const current = deviceSchema.parse(
      await (await asDisplay(GET_CURRENT, "GET", "/api/v1/devices/current")).json(),
    );
    expect(current.elevation).toEqual(elevation);

    expect((await asDisplay(DELETE, "DELETE", "/api/v1/devices/elevate")).status).toBe(204);
    const locked = deviceSchema.parse(
      await (await asDisplay(GET_CURRENT, "GET", "/api/v1/devices/current")).json(),
    );
    expect(locked.elevation).toBeNull();
    expect((await asDisplay(DELETE, "DELETE", "/api/v1/devices/elevate")).status).toBe(204);
  });
});
