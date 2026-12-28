// route.int.test.ts: GET /api/v1/updates: admins only (401 without a session, 403 for an adult, a child, and a
// display); an admin gets the update check's status, off while APP_UPDATE_CHECK_URL is unset.

process.env.APP_BASE_URL = "http://localhost:3000";
process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";

import { getDb } from "@app/core";
import { updateStatusSchema } from "@app/shared";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { GET } from "./route";
import { call, seedHousehold, type Seed } from "../members/test-support";

vi.mock("@/server/principal", () => import("../members/test-support"));

let seed: Seed;

beforeAll(async () => {
  seed = await seedHousehold();
});

afterEach(() => {
  delete process.env.APP_UPDATE_CHECK_URL;
});

afterAll(async () => {
  await getDb().$disconnect();
});

describe("/api/v1/updates", () => {
  it("OPS-4: is for admins only", async () => {
    expect((await call(GET, "GET", "/api/v1/updates")).status).toBe(401);
    for (const principal of [seed.adult, seed.child, seed.display]) {
      expect((await call(GET, "GET", "/api/v1/updates", { principal })).status).toBe(403);
    }
  });

  it("OPS-4: is off without an address, and waits for the worker's first check with one", async () => {
    const off = await call(GET, "GET", "/api/v1/updates", { principal: seed.admin });
    expect(off.status).toBe(200);
    // Outside a build the version isn't baked in, so the route reports `dev`, as /healthz does.
    expect(updateStatusSchema.parse(await off.json())).toEqual({
      status: "off",
      current: "dev",
      latest: null,
      checkedAt: null,
      errorCode: null,
    });
    process.env.APP_UPDATE_CHECK_URL =
      "https://git.example.com/api/v1/repos/owner/lantern/releases/latest";
    const unchecked = await call(GET, "GET", "/api/v1/updates", { principal: seed.admin });
    expect(updateStatusSchema.parse(await unchecked.json()).status).toBe("unchecked");
  });
});
