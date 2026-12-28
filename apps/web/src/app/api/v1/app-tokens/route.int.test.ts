// route.int.test.ts: the app-token routes: POST /api/v1/app-tokens's refusals, and /api/v1/me/app-tokens for a person
// only: 401 without credentials, 403 for a display, a person's list, and a revoke answering 204.

// Signing in with a real password, and what the tokens do, are app-tokens.int.test.ts's in core.

process.env.APP_BASE_URL = "http://localhost:3000";
process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";

import { getDb } from "@app/core";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { POST } from "./route";
import { GET } from "../me/app-tokens/route";
import { DELETE } from "../me/app-tokens/[id]/route";
import { call, seedHousehold, type Seed } from "../members/test-support";

vi.mock("@/server/principal", () => import("../members/test-support"));

let seed: Seed;

beforeAll(async () => {
  seed = await seedHousehold();
});

afterAll(async () => {
  await getDb().$disconnect();
});

describe("POST /api/v1/app-tokens", () => {
  it("APP-6: checks the body, and refuses a login without that password as 401", async () => {
    const bad = await call(POST, "POST", "/api/v1/app-tokens", {
      body: { email: "jo@example.com" },
    });
    expect(bad.status).toBe(400);
    // The seeded logins have no password, so even Jo's email fails as a wrong password would.
    const wrong = await call(POST, "POST", "/api/v1/app-tokens", {
      body: { email: "jo@example.com", password: "anything at all", name: "Jo's phone" },
    });
    expect(wrong.status).toBe(401);
    expect(((await wrong.json()) as { code: string }).code).toBe("invalid_credentials");
  });
});

describe("/api/v1/me/app-tokens", () => {
  it("is a signed-in person's own", async () => {
    expect((await call(GET, "GET", "/api/v1/me/app-tokens")).status).toBe(401);
    expect(
      (await call(GET, "GET", "/api/v1/me/app-tokens", { principal: seed.display })).status,
    ).toBe(403);
    const revoke = await call(DELETE, "DELETE", "/api/v1/me/app-tokens/x", {
      principal: seed.display,
      params: { id: "0199a7d2-0000-7000-8000-000000000000" },
    });
    expect(revoke.status).toBe(403);
  });

  it("lists the person's apps and revokes one with 204", async () => {
    const row = await getDb().appToken.create({
      data: { userId: "user-jo", name: "Jo's phone", tokenHash: "hash-of-jo" },
    });
    const listed = await call(GET, "GET", "/api/v1/me/app-tokens", { principal: seed.admin });
    expect(listed.status).toBe(200);
    const { tokens } = (await listed.json()) as { tokens: { id: string; name: string }[] };
    expect(tokens).toEqual([expect.objectContaining({ id: row.id, name: "Jo's phone" })]);
    const revoked = await call(DELETE, "DELETE", `/api/v1/me/app-tokens/${row.id}`, {
      principal: seed.admin,
      params: { id: row.id },
    });
    expect(revoked.status).toBe(204);
    const after = await call(GET, "GET", "/api/v1/me/app-tokens", { principal: seed.admin });
    expect(((await after.json()) as { tokens: unknown[] }).tokens).toEqual([]);
  });

  it("refuses an id that isn't one", async () => {
    const bad = await call(DELETE, "DELETE", "/api/v1/me/app-tokens/nope", {
      principal: seed.admin,
      params: { id: "nope" },
    });
    expect(bad.status).toBe(400);
  });
});
