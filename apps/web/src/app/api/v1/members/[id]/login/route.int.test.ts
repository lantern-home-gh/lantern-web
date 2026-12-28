// route.int.test.ts: PUT and DELETE /api/v1/members/:id/login: 401 without credentials; only an admin gives, resets, or
// removes a login (403 for the adult, child, contributor, and display); a new login can sign in through Better Auth.

// A taken email is 409; removing the last admin's login is 409; a member without one is 409 on DELETE.

process.env.APP_BASE_URL = "http://localhost:3000";
process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";
// A trusted proxy range, so each sign-in below can come from its own client address: Better Auth limits sign-in
// attempts per address, and this file signs in more often than one address may in ten seconds.
process.env.APP_TRUST_PROXY = "10.0.0.0/8";

import { getAuth, getDb, type Principal } from "@app/core";
import { memberSchema } from "@app/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { call, seedHousehold, type Seed } from "../../test-support";
import { DELETE, PUT } from "./route";

vi.mock("@/server/principal", () => import("../../test-support"));

const PASSWORD = "correct horse battery";
let seed: Seed;
let clients = 0;

beforeAll(async () => {
  seed = await seedHousehold();
});

afterAll(async () => {
  await getDb().$disconnect();
});

/**
 * Whether Better Auth accepts the credentials.
 *
 * @param email - The login.
 * @param password - Its password.
 * @returns True on a 200 from sign-in.
 */
async function canSignIn(email: string, password: string): Promise<boolean> {
  const response = await getAuth().handler(
    new Request("http://localhost:3000/api/auth/sign-in/email", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: "http://localhost:3000",
        "x-forwarded-for": `203.0.113.${String((clients += 1))}, 10.0.0.2`,
      },
      body: JSON.stringify({ email, password }),
    }),
  );
  return response.status === 200;
}

/**
 * A display unlocked with the admin's PIN.
 *
 * @returns Its principal.
 */
const elevatedAdmin = (): Principal => ({
  kind: "device-elevated",
  deviceId: "0190f3a0-0000-7000-8000-0000000000d1",
  memberId: seed.ids.admin,
  role: "admin",
});

describe("PUT /api/v1/members/:id/login", () => {
  const body = { email: "kit@example.com", password: PASSWORD };

  it("MEM-1: refuses everyone but an admin", async () => {
    const id = seed.ids.child;
    expect(
      (await call(PUT, "PUT", `/api/v1/members/${id}/login`, { params: { id }, body })).status,
    ).toBe(401);
    for (const principal of [seed.adult, seed.child, seed.contributor, seed.display]) {
      const response = await call(PUT, "PUT", `/api/v1/members/${id}/login`, {
        principal,
        params: { id },
        body,
      });

      expect(response.status).toBe(403);
    }
  });

  // An admin's PIN lent a display the admin's role, so a watched PIN could take over any login for good (#1353).
  it("MEM-1: refuses a display even with an admin's PIN", async () => {
    const id = seed.ids.child;
    const response = await call(PUT, "PUT", `/api/v1/members/${id}/login`, {
      principal: elevatedAdmin(),
      params: { id },
      body,
    });
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ code: "session_required" });
  });

  it("gives the child a login they can sign in with, then resets it", async () => {
    const id = seed.ids.child;
    const taken = await call(PUT, "PUT", `/api/v1/members/${id}/login`, {
      principal: seed.admin,
      params: { id },
      body: { ...body, email: "jo@example.com" },
    });
    expect(taken.status).toBe(409);
    expect(await taken.json()).toMatchObject({ code: "email_taken" });
    const short = await call(PUT, "PUT", `/api/v1/members/${id}/login`, {
      principal: seed.admin,
      params: { id },
      body: { ...body, password: "short" },
    });
    expect(short.status).toBe(400);
    // ASVS 6.2.4: one of the most common passwords is refused, whatever its case, on a new login and on a reset.
    const common = await call(PUT, "PUT", `/api/v1/members/${id}/login`, {
      principal: seed.admin,
      params: { id },
      body: { ...body, password: "QwertyUIOP" },
    });
    expect(common.status).toBe(422);
    expect(((await common.json()) as { code: string }).code).toBe("common_password");

    const created = await call(PUT, "PUT", `/api/v1/members/${id}/login`, {
      principal: seed.admin,
      params: { id },
      body,
    });

    expect(created.status).toBe(200);
    expect(memberSchema.parse(await created.json())).toMatchObject({
      id,
      email: "kit@example.com",
    });
    expect(await canSignIn("kit@example.com", PASSWORD)).toBe(true);

    const reset = await call(PUT, "PUT", `/api/v1/members/${id}/login`, {
      principal: seed.admin,
      params: { id },
      body: { email: "kit@example.com", password: "a different one" },
    });

    expect(reset.status).toBe(200);
    const commonReset = await call(PUT, "PUT", `/api/v1/members/${id}/login`, {
      principal: seed.admin,
      params: { id },
      body: { email: "kit@example.com", password: "sunshine" },
    });
    expect(commonReset.status).toBe(422);
    expect(await canSignIn("kit@example.com", PASSWORD)).toBe(false);
    expect(await canSignIn("kit@example.com", "a different one")).toBe(true);
  });
});

describe("DELETE /api/v1/members/:id/login", () => {
  it("MEM-1: refuses everyone but an admin, and the last admin's own login", async () => {
    const id = seed.ids.child;
    for (const principal of [
      seed.adult,
      seed.child,
      seed.contributor,
      seed.display,
      elevatedAdmin(),
    ]) {
      const response = await call(DELETE, "DELETE", `/api/v1/members/${id}/login`, {
        principal,
        params: { id },
      });

      expect(response.status).toBe(403);
    }
    const last = await call(DELETE, "DELETE", `/api/v1/members/${seed.ids.admin}/login`, {
      principal: seed.admin,
      params: { id: seed.ids.admin },
    });
    expect(last.status).toBe(409);
    expect(await last.json()).toMatchObject({ code: "last_admin" });
  });

  it("removes the login, and answers 409 when there is none", async () => {
    const id = seed.ids.child;

    const response = await call(DELETE, "DELETE", `/api/v1/members/${id}/login`, {
      principal: seed.admin,
      params: { id },
    });

    expect(response.status).toBe(200);
    expect(memberSchema.parse(await response.json())).toMatchObject({
      id,
      email: null,
      active: true,
    });
    expect(await canSignIn("kit@example.com", "a different one")).toBe(false);
    const again = await call(DELETE, "DELETE", `/api/v1/members/${id}/login`, {
      principal: seed.admin,
      params: { id },
    });
    expect(again.status).toBe(409);
    expect(await again.json()).toMatchObject({ code: "no_login" });
  });
});
