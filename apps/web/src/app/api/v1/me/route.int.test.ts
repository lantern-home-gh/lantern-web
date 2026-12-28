// route.int.test.ts: GET /api/v1/me answers 401 without a session and the account with one, through the real session
// resolver and Better Auth instance (built from the environment, as in the app).

// The member, and their first-run stage, appear once a member row is linked to the login.

process.env.APP_BASE_URL = "http://localhost:3000";
process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";

import { createAccount, getAuth, getDb, getAppEnv } from "@app/core";
import { meResponseSchema } from "@app/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { GET } from "./route";

const context = { params: Promise.resolve({}) };
let cookie = "";
let userId = "";

beforeAll(async () => {
  const user = await createAccount({
    email: "hal@example.com",
    name: "Hal",
    password: "long enough",
  });
  userId = user.id;
  const response = await getAuth().handler(
    new Request("http://localhost:3000/api/auth/sign-in/email", {
      method: "POST",
      headers: { "content-type": "application/json", origin: "http://localhost:3000" },
      body: JSON.stringify({ email: user.email, password: "long enough" }),
    }),
  );
  expect(response.status).toBe(200);
  cookie = response.headers
    .getSetCookie()
    .map((line) => line.split(";")[0])
    .join("; ");
});

afterAll(async () => {
  await getDb().$disconnect();
});

describe("GET /api/v1/me", () => {
  it("answers 401 without a session", async () => {
    const response = await GET(new Request("http://localhost:3000/api/v1/me"), context);

    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({ status: 401, code: "unauthenticated" });
  });

  it("returns the account behind the session cookie, with no member until one is linked", async () => {
    const response = await GET(
      new Request("http://localhost:3000/api/v1/me", { headers: { cookie } }),
      context,
    );

    expect(response.status).toBe(200);
    const raw: unknown = await response.json();
    // Sent as null, not left out: the schema's default would hide a route that forgot it.
    expect(raw).toHaveProperty("onboarding", null);
    expect(meResponseSchema.parse(raw)).toEqual({
      user: { id: userId, email: "hal@example.com", name: "Hal" },
      member: null,
      environment: getAppEnv(),
      passwordChangeRequired: false,
      onboarding: null,
    });

    const member = await getDb().member.create({
      data: { name: "Hal", color: "teal", role: "adult", userId },
    });
    const linked = await GET(
      new Request("http://localhost:3000/api/v1/me", { headers: { cookie } }),
      context,
    );
    const body = meResponseSchema.parse(await linked.json());
    expect(body.member).toMatchObject({
      id: member.id,
      name: "Hal",
      color: "teal",
      role: "adult",
      birthday: null,
    });
    // A member added since the first run shipped starts at the welcome (SET-6).
    expect(body.onboarding).toBe("welcome");
  });

  it("ASVS 6.4.1: says a password the CLI generated must be changed first, and is signed out once it expires", async () => {
    const db = getDb();
    await db.temporaryPassword.create({
      data: { userId, expiresAt: new Date(Date.now() + 60 * 60 * 1000) },
    });
    try {
      const pending = await GET(
        new Request("http://localhost:3000/api/v1/me", { headers: { cookie } }),
        context,
      );
      expect(pending.status).toBe(200);
      const body = meResponseSchema.parse(await pending.json());
      expect(body.passwordChangeRequired).toBe(true);
      // The stage is still answered: the app's password gate comes before anything of the first run.
      expect(body.onboarding).toBe("welcome");

      await db.temporaryPassword.update({
        where: { userId },
        data: { expiresAt: new Date(Date.now() - 1000) },
      });
      const expired = await GET(
        new Request("http://localhost:3000/api/v1/me", { headers: { cookie } }),
        context,
      );
      expect(expired.status).toBe(401);
    } finally {
      await db.temporaryPassword.deleteMany({ where: { userId } });
    }
  });

  it("treats a forged cookie as no session", async () => {
    const response = await GET(
      new Request("http://localhost:3000/api/v1/me", {
        headers: { cookie: "lantern.session_token=forged.signature" },
      }),
      context,
    );

    expect(response.status).toBe(401);
  });
});
