// route.int.test.ts: GET /api/v1/setup/status is public, reports incomplete with the token's source before setup,
// and complete afterwards.

process.env.APP_BASE_URL = "http://localhost:3000";
process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";
delete process.env.APP_SETUP_TOKEN;

import { getDb } from "@app/core";
import { setupStatusSchema } from "@app/shared";
import { afterAll, describe, expect, it } from "vitest";
import { GET } from "./route";

const context = { params: Promise.resolve({}) };

afterAll(async () => {
  await getDb().$disconnect();
});

describe("GET /api/v1/setup/status", () => {
  it("reports an incomplete setup with the token in the log, then a complete one", async () => {
    const before = await GET(new Request("http://localhost:3000/api/v1/setup/status"), context);
    expect(before.status).toBe(200);
    expect(before.headers.get("cache-control")).toBe("no-store");
    expect(setupStatusSchema.parse(await before.json())).toEqual({
      complete: false,
      tokenSource: "log",
    });

    await getDb().household.create({ data: { name: "Done", timezone: "UTC" } });

    const after = await GET(new Request("http://localhost:3000/api/v1/setup/status"), context);
    expect(setupStatusSchema.parse(await after.json())).toEqual({
      complete: true,
      tokenSource: "log",
    });
  });
});
