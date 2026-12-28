// route.int.test.ts: GET /api/v1/household answers 401 without credentials, 403 for a login without a member, and
// the settings for a member and a display.

process.env.APP_BASE_URL = "http://localhost:3000";
process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";

import { getDb } from "@app/core";
import { householdSchema } from "@app/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { GET } from "./route";
import { call, seedHousehold, type Seed } from "../members/test-support";

vi.mock("@/server/principal", () => import("../members/test-support"));

let seed: Seed;

beforeAll(async () => {
  seed = await seedHousehold();
});

afterAll(async () => {
  await getDb().$disconnect();
});

describe("GET /api/v1/household", () => {
  it("answers 401 without credentials, 403 for an unlinked login, and the settings otherwise", async () => {
    expect((await call(GET, "GET", "/api/v1/household")).status).toBe(401);
    const unlinked = await call(GET, "GET", "/api/v1/household", {
      principal: { kind: "user", userId: "nobody", memberId: null, role: null },
    });
    expect(unlinked.status).toBe(403);
    for (const principal of [seed.child, seed.display]) {
      const response = await call(GET, "GET", "/api/v1/household", { principal });
      expect(response.status).toBe(200);
      expect(householdSchema.parse(await response.json())).toMatchObject({
        name: "The Does",
        timezone: "Europe/London",
        weekStart: 0,
        timeFormat: "h12",
      });
    }
  });
});
