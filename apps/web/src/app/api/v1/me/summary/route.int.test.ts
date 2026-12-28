// route.int.test.ts: GET /api/v1/me/summary: 401 without credentials, 403 for a display, and a person's summary.

// What the summary holds is summary.int.test.ts's, against the demo household.

process.env.APP_BASE_URL = "http://localhost:3000";
process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";

import { getDb } from "@app/core";
import { summarySchema } from "@app/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { GET } from "./route";
import { call, seedHousehold, type Seed } from "../../members/test-support";

vi.mock("@/server/principal", () => import("../../members/test-support"));

let seed: Seed;

beforeAll(async () => {
  seed = await seedHousehold();
});

afterAll(async () => {
  await getDb().$disconnect();
});

describe("GET /api/v1/me/summary", () => {
  it("APP-7: is a signed-in person's own", async () => {
    expect((await call(GET, "GET", "/api/v1/me/summary")).status).toBe(401);
    expect((await call(GET, "GET", "/api/v1/me/summary", { principal: seed.display })).status).toBe(
      403,
    );
    const response = await call(GET, "GET", "/api/v1/me/summary", { principal: seed.adult });
    expect(response.status).toBe(200);
    const summary = summarySchema.parse(await response.json());
    expect(summary.grocery).toEqual({ unchecked: 0, next: [] });
  });
});
