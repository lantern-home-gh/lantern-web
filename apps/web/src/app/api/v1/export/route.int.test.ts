// route.int.test.ts: GET /api/v1/export: 401 without a session, 403 for an adult, a child, and a display, even with an
// admin's PIN, and a zip attachment for a signed-in admin.

process.env.APP_BASE_URL = "http://localhost:3000";
process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";

import { getDb } from "@app/core";
import { unzipSync } from "fflate";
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

describe("GET /api/v1/export", () => {
  it("is for admins only", async () => {
    expect((await call(GET, "GET", "/api/v1/export")).status).toBe(401);
    // #1757: an admin's PIN at the wall doesn't open the household's data in bulk.
    for (const principal of [seed.adult, seed.child, seed.display, seed.elevatedAdmin]) {
      expect((await call(GET, "GET", "/api/v1/export", { principal })).status).toBe(403);
    }
  });

  it("answers an admin with the zip as an attachment", async () => {
    const response = await call(GET, "GET", "/api/v1/export", { principal: seed.admin });
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("application/zip");
    expect(response.headers.get("content-disposition")).toMatch(
      /^attachment; filename="lantern-export-\d{4}-\d{2}-\d{2}\.zip"$/,
    );
    const files = unzipSync(new Uint8Array(await response.arrayBuffer()));
    expect(JSON.parse(new TextDecoder().decode(files["data.json"]))).toMatchObject({
      format: "lantern-export",
    });
  });
});
