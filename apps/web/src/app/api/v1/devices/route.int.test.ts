// route.int.test.ts: the pairing and device routes together.

// A display gets a code, polls it, is approved by an admin (not by an adult), receives the device cookie with the right
// attributes, is a device principal that admin endpoints refuse, and loses everything at once when revoked. One from the
// Google TV app starts in No touch, which the admin can turn off.

process.env.APP_BASE_URL = "http://localhost:3000";
process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";

import { getDb } from "@app/core";
import { deviceSchema, devicesResponseSchema, pairingCodeResponseSchema } from "@app/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { NextRouteContext, RouteHandler } from "@/server/route";
import { GET as listDevices } from "./route";
import { GET as currentDevice } from "./current/route";
import { DELETE as revoke, GET as getDevice, PATCH as patchDevice } from "./[id]/route";
import { POST as approve } from "./pairing-codes/[code]/approve/route";
import { GET as poll } from "./pairing-codes/[code]/route";
import { POST as createCode } from "./pairing-codes/route";
import { call, seedHousehold, type Seed } from "./test-support";
import { GET as listMembers } from "../members/route";

vi.mock("@/server/principal", () => import("./test-support"));

const NONCE = "nonce-".padEnd(40, "0");
let seed: Seed;

beforeAll(async () => {
  seed = await seedHousehold();
});

afterAll(async () => {
  await getDb().$disconnect();
});

/**
 * A request from the display: no session header, a cookie when it has one.
 *
 * @param handler - The route.
 * @param method - The method.
 * @param path - The path.
 * @param options - The request's parts.
 * @param options.cookie - The `Cookie` header.
 * @param options.nonce - The pairing nonce, sent as the display sends it: in `X-Pairing-Nonce`.
 * @param options.userAgent - The `User-Agent` header.
 * @param options.params - The dynamic segments.
 * @param options.body - Sent as JSON.
 * @returns The response.
 */
function asDisplay(
  handler: RouteHandler,
  method: string,
  path: string,
  options: {
    cookie?: string;
    nonce?: string;
    userAgent?: string;
    params?: Record<string, string>;
    body?: unknown;
  } = {},
): Promise<Response> {
  const headers = new Headers();
  if (options.cookie !== undefined) headers.set("cookie", options.cookie);
  if (options.nonce !== undefined) headers.set("x-pairing-nonce", options.nonce);
  if (options.userAgent !== undefined) headers.set("user-agent", options.userAgent);
  if (options.body !== undefined) headers.set("content-type", "application/json");
  const context: NextRouteContext = { params: Promise.resolve(options.params ?? {}) };
  return handler(
    new Request(`http://localhost:3000${path}`, {
      method,
      headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
    }),
    context,
  );
}

describe("display pairing", () => {
  it("pairs a display and revokes it", async () => {
    const created = await asDisplay(createCode, "POST", "/api/v1/devices/pairing-codes", {
      body: { nonce: NONCE, viewportWidth: 1024 },
    });
    expect(created.status).toBe(201);
    const { code } = pairingCodeResponseSchema.parse(await created.json());
    const pollPath = `/api/v1/devices/pairing-codes/${code}`;

    expect(
      (await asDisplay(poll, "GET", pollPath, { params: { code }, nonce: NONCE })).status,
    ).toBe(200);
    const wrongNonce = await asDisplay(poll, "GET", pollPath, {
      params: { code },
      nonce: "x".repeat(40),
    });
    expect(wrongNonce.status).toBe(403);
    // ASVS 14.2.1: the nonce belongs in the header; without it, no poll.
    const noNonce = await asDisplay(poll, "GET", pollPath, { params: { code } });
    expect(noNonce.status).toBe(422);
    // Nor in the query string, which proxies log: a page from before #919 sent it there.
    const inQuery = await asDisplay(poll, "GET", `${pollPath}?nonce=${NONCE}`, {
      params: { code },
    });
    expect(inQuery.status).toBe(422);
    const unknown = await asDisplay(poll, "GET", "/api/v1/devices/pairing-codes/ABCDEF", {
      params: { code: "ABCDEF" },
      nonce: NONCE,
    });
    expect(unknown.status).toBe(404);

    const approvePath = `/api/v1/devices/pairing-codes/${code}/approve`;
    expect(
      (await call(approve, "POST", approvePath, { params: { code }, body: { name: "Kitchen" } }))
        .status,
    ).toBe(401);
    for (const principal of [seed.adult, seed.child, seed.display]) {
      const refused = await call(approve, "POST", approvePath, {
        principal,
        params: { code },
        body: { name: "Kitchen" },
      });
      expect(refused.status).toBe(403);
    }
    const approved = await call(approve, "POST", approvePath, {
      principal: seed.admin,
      params: { code },
      body: { name: "Kitchen" },
    });
    expect(approved.status).toBe(201);
    const device = deviceSchema.parse(await approved.json());
    expect(device.defaultView).toBe("schedule");

    const claimed = await asDisplay(poll, "GET", pollPath, { params: { code }, nonce: NONCE });
    expect(claimed.status).toBe(200);
    expect((await claimed.json()) as { status: string }).toMatchObject({ status: "approved" });
    const cookie = claimed.headers.get("set-cookie") ?? "";
    // Plain HTTP in this test: no `__Host-`, no `Secure`; HTTPS adds both (device-cookie.ts).
    expect(cookie).toMatch(
      /^lantern\.device=[0-9a-f]{64}; Path=\/; HttpOnly; SameSite=Lax; Max-Age=\d+$/,
    );
    const credential = cookie.split(";")[0] ?? "";

    // The display is its own principal: it can read its record and the members, but not the admin's lists.
    const me = await asDisplay(currentDevice, "GET", "/api/v1/devices/current", {
      cookie: credential,
    });
    expect(me.status).toBe(200);
    expect(deviceSchema.parse(await me.json()).id).toBe(device.id);
    expect(
      (await asDisplay(listMembers, "GET", "/api/v1/members", { cookie: credential })).status,
    ).toBe(200);
    expect(
      (await asDisplay(listDevices, "GET", "/api/v1/devices", { cookie: credential })).status,
    ).toBe(403);
    expect(
      (
        await asDisplay(patchDevice, "PATCH", `/api/v1/devices/${device.id}`, {
          cookie: credential,
          params: { id: device.id },
          body: { name: "Mine" },
        })
      ).status,
    ).toBe(403);
    expect(
      (await call(currentDevice, "GET", "/api/v1/devices/current", { principal: seed.admin }))
        .status,
    ).toBe(403);

    // The admin renames it and lists it.
    const renamed = await call(patchDevice, "PATCH", `/api/v1/devices/${device.id}`, {
      principal: seed.admin,
      params: { id: device.id },
      body: { name: "Kitchen wall" },
    });
    expect(renamed.status).toBe(200);
    const listed = await call(listDevices, "GET", "/api/v1/devices", { principal: seed.admin });
    expect(devicesResponseSchema.parse(await listed.json()).map((d) => d.name)).toEqual([
      "Kitchen wall",
    ]);

    // Revoked: the next request with the same cookie is anonymous.
    const revoked = await call(revoke, "DELETE", `/api/v1/devices/${device.id}`, {
      principal: seed.admin,
      params: { id: device.id },
    });
    expect(revoked.status).toBe(204);
    expect(
      (await asDisplay(currentDevice, "GET", "/api/v1/devices/current", { cookie: credential }))
        .status,
    ).toBe(401);
    expect(
      (await asDisplay(listMembers, "GET", "/api/v1/members", { cookie: credential })).status,
    ).toBe(401);
    const gone = await call(getDevice, "GET", `/api/v1/devices/${device.id}`, {
      principal: seed.admin,
      params: { id: device.id },
    });
    expect(deviceSchema.parse(await gone.json()).revokedAt).not.toBeNull();
  });

  it("DSP-11: starts a display from the Google TV app in No touch, which the admin can turn off", async () => {
    const userAgent = "Mozilla/5.0 (Linux; Android 14; Chromecast; wv) LanternDisplay/1.0";
    const created = await asDisplay(createCode, "POST", "/api/v1/devices/pairing-codes", {
      body: { nonce: NONCE, viewportWidth: 1920 },
      userAgent,
    });
    const { code } = pairingCodeResponseSchema.parse(await created.json());
    const approved = await call(approve, "POST", `/api/v1/devices/pairing-codes/${code}/approve`, {
      principal: seed.admin,
      params: { code },
      body: { name: "Living room TV" },
    });
    expect(approved.status).toBe(201);
    const device = deviceSchema.parse(await approved.json());
    expect(device.settings.noTouch).toBe(true);

    const changed = await call(patchDevice, "PATCH", `/api/v1/devices/${device.id}`, {
      principal: seed.admin,
      params: { id: device.id },
      body: { settings: { noTouch: false } },
    });
    expect(changed.status).toBe(200);
    // Still off once the TV has its credential, and each time it asks after that.
    const claimed = await asDisplay(poll, "GET", `/api/v1/devices/pairing-codes/${code}`, {
      params: { code },
      nonce: NONCE,
      userAgent,
    });
    const me = await asDisplay(currentDevice, "GET", "/api/v1/devices/current", {
      cookie: (claimed.headers.get("set-cookie") ?? "").split(";")[0],
    });
    expect(deviceSchema.parse(await me.json()).settings.noTouch).toBe(false);
  });

  it("refuses a malformed code and a short nonce with 400", async () => {
    const bad = await asDisplay(createCode, "POST", "/api/v1/devices/pairing-codes", {
      body: { nonce: "short" },
    });
    expect(bad.status).toBe(400);
    const malformed = await asDisplay(poll, "GET", "/api/v1/devices/pairing-codes/0O1I", {
      params: { code: "0O1I" },
      nonce: NONCE,
    });
    expect(malformed.status).toBe(400);
  });
});
