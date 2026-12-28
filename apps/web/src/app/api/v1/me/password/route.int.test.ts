// route.int.test.ts: PUT /api/v1/me/password: 401 without credentials, 403 for a display, 400 for a new password
// outside 8 to 128 characters, and 409 `no_login` for a person without a password.

// The change itself is password.int.test.ts's, against real sessions.

process.env.APP_BASE_URL = "http://localhost:3000";
process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";

import { getDb } from "@app/core";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { PUT } from "./route";
import { call, seedHousehold, type Seed } from "../../members/test-support";

vi.mock("@/server/principal", () => import("../../members/test-support"));

let seed: Seed;
const body = {
  currentPassword: "correct horse battery staple",
  newPassword: "a better passphrase",
};

beforeAll(async () => {
  seed = await seedHousehold();
});

afterAll(async () => {
  await getDb().$disconnect();
});

describe("PUT /api/v1/me/password", () => {
  it("ASVS 6.2.2: is a signed-in person's own", async () => {
    expect((await call(PUT, "PUT", "/api/v1/me/password", { body })).status).toBe(401);
    const display = await call(PUT, "PUT", "/api/v1/me/password", {
      principal: seed.display,
      body,
    });
    expect(display.status).toBe(403);
  });

  it("checks the new password's length, and needs a password to change", async () => {
    const short = await call(PUT, "PUT", "/api/v1/me/password", {
      principal: seed.admin,
      body: { ...body, newPassword: "short" },
    });
    expect(short.status).toBe(400);
    // The seeded logins have no password of their own.
    const none = await call(PUT, "PUT", "/api/v1/me/password", { principal: seed.admin, body });
    expect(none.status).toBe(409);
    expect(((await none.json()) as { code: string }).code).toBe("no_login");
  });
});
