// auth.int.test.ts: Better Auth against the test database, through its own handler.

// Sign-in and the cookie it sets, sign-up disabled, rate limiting, the client address behind a trusted proxy and a
// forged one without, the session resolving to a principal, a sign-in ending the browser's earlier session, and no
// outbound call in any of it.

import { afterAll, describe, expect, it, vi } from "vitest";
import { getDb } from "../db";
import { createAccount } from "./account";
import { createAuth, type Auth } from "./auth";
import { principalFromSession } from "./session";

const db = getDb();
// Installed before any instance exists, so telemetry at start-up would be caught too.
const fetchSpy = vi.spyOn(globalThis, "fetch");
const SECRET = "0123456789abcdef0123456789abcdef";
const PASSWORD = "correct horse battery staple";

// A real installation: HTTPS behind a proxy in 10.0.0.0/8. Each test forges its own client address, so the
// rate-limit buckets (one per address and path, in memory shared by every instance in this process) don't collide.
const PROXIED_ORIGIN = "https://lantern.example.com";
const proxied = createAuth(db, {
  APP_BASE_URL: PROXIED_ORIGIN,
  APP_SECRET_KEY: SECRET,
  APP_TRUST_PROXY: "10.0.0.0/8",
});
// The local stack: plain http://localhost, nothing in front.
const DIRECT_ORIGIN = "http://localhost:3000";
const direct = createAuth(db, { APP_BASE_URL: DIRECT_ORIGIN, APP_SECRET_KEY: SECRET });

afterAll(async () => {
  await db.$disconnect();
});

/**
 * POSTs JSON to one of Better Auth's endpoints as a browser on the instance's own origin would.
 *
 * @param auth - The instance.
 * @param origin - Its base URL's origin; also sent as the Origin header.
 * @param path - The endpoint under `/api/auth`.
 * @param body - Sent as JSON.
 * @param headers - Extra headers.
 * @returns The response.
 */
function post(
  auth: Auth,
  origin: string,
  path: string,
  body: unknown,
  headers: Record<string, string> = {},
): Promise<Response> {
  return auth.handler(
    new Request(`${origin}/api/auth${path}`, {
      method: "POST",
      headers: { "content-type": "application/json", origin, ...headers },
      body: JSON.stringify(body),
    }),
  );
}

/**
 * Signs in.
 *
 * @param auth - The instance.
 * @param origin - Its base URL's origin.
 * @param email - The account.
 * @param password - The attempt.
 * @param ip - Sent as X-Forwarded-For when given.
 * @returns The response.
 */
function signIn(auth: Auth, origin: string, email: string, password: string, ip?: string) {
  return post(
    auth,
    origin,
    "/sign-in/email",
    { email, password },
    ip === undefined ? {} : { "x-forwarded-for": ip },
  );
}

/**
 * The newest session of a user, as stored.
 *
 * @param userId - The user.
 * @returns The session row.
 */
async function latestSession(userId: string) {
  return db.session.findFirstOrThrow({ where: { userId }, orderBy: { createdAt: "desc" } });
}

/**
 * The session cookie line of a sign-in response.
 *
 * @param response - The response.
 * @param name - The cookie's name.
 * @returns The whole Set-Cookie line.
 * @throws Error when the response sets no such cookie.
 */
function sessionCookie(response: Response, name: string): string {
  const line = response.headers.getSetCookie().find((cookie) => cookie.startsWith(`${name}=`));
  if (line === undefined) {
    throw new Error(`no ${name} cookie in ${response.headers.getSetCookie().join(" | ")}`);
  }
  return line;
}

describe("APP-1: Better Auth sessions", () => {
  it("signs in with the right password and sets a host-only, httpOnly, lax, Secure session cookie", async () => {
    await createAccount({ email: "Ada@example.com", name: "Ada", password: PASSWORD }, proxied);

    const response = await signIn(
      proxied,
      PROXIED_ORIGIN,
      "ada@example.com",
      PASSWORD,
      "203.0.113.1, 10.0.0.2",
    );

    expect(response.status).toBe(200);
    const cookie = sessionCookie(response, "__Secure-lantern.session_token");
    expect(cookie).toMatch(/; HttpOnly/i);
    expect(cookie).toMatch(/; SameSite=Lax/i);
    expect(cookie).toMatch(/; Secure/i);
    expect(cookie).toMatch(/; Path=\//i);
    // No Domain attribute: prod and dev on sibling subdomains must never share a session (SPEC Section 10).
    expect(cookie).not.toMatch(/Domain=/i);
  });

  it("rejects a wrong password with 401 and no cookie", async () => {
    const response = await signIn(
      proxied,
      PROXIED_ORIGIN,
      "ada@example.com",
      "not it",
      "203.0.113.2, 10.0.0.2",
    );

    expect(response.status).toBe(401);
    expect(
      response.headers
        .getSetCookie()
        .some((c) => c.includes("session_token=") && !c.includes("session_token=;")),
    ).toBe(false);
  });

  it("rejects public sign-up", async () => {
    const response = await post(
      proxied,
      PROXIED_ORIGIN,
      "/sign-up/email",
      { email: "mallory@example.com", name: "Mallory", password: PASSWORD },
      { "x-forwarded-for": "203.0.113.3, 10.0.0.2" },
    );

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code: "EMAIL_PASSWORD_SIGN_UP_DISABLED" });
    expect(await db.user.count({ where: { email: "mallory@example.com" } })).toBe(0);
  });

  it("records the client address from the first untrusted hop of a trusted proxy chain", async () => {
    const user = await createAccount(
      { email: "bob@example.com", name: "Bob", password: PASSWORD },
      proxied,
    );

    expect(
      (await signIn(proxied, PROXIED_ORIGIN, user.email, PASSWORD, "198.51.100.7, 10.0.0.2"))
        .status,
    ).toBe(200);
    expect((await latestSession(user.id)).ipAddress).toBe("198.51.100.7");

    // Two trusted hops: the walk from the right skips both.
    expect(
      (
        await signIn(
          proxied,
          PROXIED_ORIGIN,
          user.email,
          PASSWORD,
          "198.51.100.8, 10.0.0.3, 10.0.0.2",
        )
      ).status,
    ).toBe(200);
    expect((await latestSession(user.id)).ipAddress).toBe("198.51.100.8");
  });

  it("limits sign-in attempts per client address and answers 429 with X-Retry-After", async () => {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const response = await signIn(
        proxied,
        PROXIED_ORIGIN,
        "ada@example.com",
        "guess",
        "203.0.113.4, 10.0.0.2",
      );
      expect(response.status).toBe(401);
    }

    const limited = await signIn(
      proxied,
      PROXIED_ORIGIN,
      "ada@example.com",
      "guess",
      "203.0.113.4, 10.0.0.2",
    );
    expect(limited.status).toBe(429);
    // Better Auth's header is X-Retry-After (seconds), not the standard Retry-After.
    expect(Number(limited.headers.get("X-Retry-After"))).toBeGreaterThan(0);

    // Another client is not locked out by it.
    const other = await signIn(
      proxied,
      PROXIED_ORIGIN,
      "ada@example.com",
      "guess",
      "203.0.113.5, 10.0.0.2",
    );
    expect(other.status).toBe(401);
  });

  // Without a trusted proxy the header can only have been written by the client, so it is ignored: the session
  // stores no address, and every client shares one bucket, which forged addresses cannot escape.
  it("ignores X-Forwarded-For without a trusted proxy, for the session and for the rate limit", async () => {
    const user = await createAccount(
      { email: "cy@example.com", name: "Cy", password: PASSWORD },
      direct,
    );

    const first = await signIn(direct, DIRECT_ORIGIN, user.email, PASSWORD, "203.0.113.10");
    expect(first.status).toBe(200);
    // In production the session stores no address. Under NODE_ENV=test (and development) Better Auth substitutes
    // 127.0.0.1 for the missing address instead; either way the forged one never reaches it.
    expect([null, "127.0.0.1"]).toContain((await latestSession(user.id)).ipAddress);
    // Under an http base URL the cookie has no Secure attribute and no __Secure- prefix, so localhost works.
    const cookie = sessionCookie(first, "lantern.session_token");
    expect(cookie).not.toMatch(/; Secure/i);
    expect(cookie).toMatch(/; HttpOnly/i);

    expect((await signIn(direct, DIRECT_ORIGIN, user.email, "guess", "203.0.113.11")).status).toBe(
      401,
    );
    expect((await signIn(direct, DIRECT_ORIGIN, user.email, "guess", "203.0.113.12")).status).toBe(
      401,
    );
    expect((await signIn(direct, DIRECT_ORIGIN, user.email, "guess", "203.0.113.13")).status).toBe(
      429,
    );
  });

  it("resolves the session cookie to a user principal, and anything else to null", async () => {
    const user = await createAccount(
      { email: "di@example.com", name: "Di", password: PASSWORD },
      proxied,
    );
    const response = await signIn(
      proxied,
      PROXIED_ORIGIN,
      user.email,
      PASSWORD,
      "203.0.113.6, 10.0.0.2",
    );
    const cookie = sessionCookie(response, "__Secure-lantern.session_token").split(";")[0] ?? "";

    expect(await principalFromSession(new Headers({ cookie }), () => proxied)).toEqual({
      kind: "user",
      userId: user.id,
      memberId: null,
      role: null,
    });
    expect(await principalFromSession(new Headers(), () => proxied)).toBeNull();
    expect(
      await principalFromSession(
        new Headers({ cookie: "__Secure-lantern.session_token=forged.signature" }),
        () => proxied,
      ),
    ).toBeNull();
    // Without the session cookie the instance isn't even asked.
    expect(
      await principalFromSession(new Headers({ cookie: "other=1" }), () => {
        throw new Error("should not be called");
      }),
    ).toBeNull();
  });

  it("signs out: the cookie is cleared and the session no longer resolves", async () => {
    const response = await signIn(
      proxied,
      PROXIED_ORIGIN,
      "di@example.com",
      PASSWORD,
      "203.0.113.7, 10.0.0.2",
    );
    const cookie = sessionCookie(response, "__Secure-lantern.session_token").split(";")[0] ?? "";

    const signedOut = await post(proxied, PROXIED_ORIGIN, "/sign-out", {}, { cookie });

    expect(signedOut.status).toBe(200);
    expect(sessionCookie(signedOut, "__Secure-lantern.session_token")).toMatch(/Max-Age=0/i);
    expect(await principalFromSession(new Headers({ cookie }), () => proxied)).toBeNull();
  });

  it("ASVS 7.2.4: signing in again on a browser ends its earlier session, and leaves others alone", async () => {
    await createAccount({ email: "eve@example.com", name: "Eve", password: PASSWORD }, proxied);
    const name = "__Secure-lantern.session_token";
    const cookieOf = (response: Response) => sessionCookie(response, name).split(";")[0] ?? "";
    const first = cookieOf(
      await signIn(proxied, PROXIED_ORIGIN, "eve@example.com", PASSWORD, "203.0.113.8, 10.0.0.2"),
    );
    // Another browser of the same person, untouched by this one's sign-ins.
    const elsewhere = cookieOf(
      await signIn(proxied, PROXIED_ORIGIN, "eve@example.com", PASSWORD, "203.0.113.9, 10.0.0.2"),
    );

    // Signing in again with the first browser's cookie still sent, as a browser does, and as someone else would on a
    // shared computer.
    const again = await post(
      proxied,
      PROXIED_ORIGIN,
      "/sign-in/email",
      { email: "di@example.com", password: PASSWORD },
      { cookie: first, "x-forwarded-for": "203.0.113.10, 10.0.0.2" },
    );
    expect(again.status).toBe(200);
    const second = cookieOf(again);
    expect(second).not.toBe(first);
    expect(await principalFromSession(new Headers({ cookie: first }), () => proxied)).toBeNull();
    expect(
      await principalFromSession(new Headers({ cookie: second }), () => proxied),
    ).toMatchObject({ kind: "user" });
    expect(
      await principalFromSession(new Headers({ cookie: elsewhere }), () => proxied),
    ).toMatchObject({ kind: "user" });

    // A wrong password ends nothing.
    const wrong = await post(
      proxied,
      PROXIED_ORIGIN,
      "/sign-in/email",
      { email: "di@example.com", password: "not the password" },
      { cookie: second, "x-forwarded-for": "203.0.113.11, 10.0.0.2" },
    );
    expect(wrong.status).toBe(401);
    expect(
      await principalFromSession(new Headers({ cookie: second }), () => proxied),
    ).toMatchObject({ kind: "user" });
  });

  // SPEC Section 9: no outbound calls. Better Auth's telemetry package is installed as a dependency; this proves it
  // stays quiet from start-up through every flow above.
  it("made no outbound request during any of this", () => {
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
