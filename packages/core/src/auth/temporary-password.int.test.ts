// temporary-password.int.test.ts: a password the operator's CLI generated, through real Better Auth sessions.

// While it's pending, its session resolves with no member, so every household route refuses it, until the person
// chooses their own; once its day is over, it no longer signs in, and a session it opened no longer resolves.

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { resetPassword } from "../admin/admin";
import { getDb } from "../db";
import { AttemptLimiter } from "../devices/elevation";
import { setMemberLogin } from "../members/members";
import { createAccount } from "./account";
import { createAuth } from "./auth";
import { changeOwnPassword } from "./password";
import { principalFromSession } from "./session";

const db = getDb();
const ORIGIN = "https://lantern.example.com";
// Behind a trusted proxy, so each sign-in below comes from its own address and has its own rate-limit bucket.
const auth = createAuth(db, {
  APP_BASE_URL: ORIGIN,
  APP_SECRET_KEY: "0123456789abcdef0123456789abcdef",
  APP_TRUST_PROXY: "10.0.0.0/8",
});
const COOKIE = "__Secure-lantern.session_token";
let userId = "";
let memberId = "";

/**
 * Signs in from a client address of its own.
 *
 * @param password - The attempt.
 * @param ip - The client's address.
 * @returns The status, the error code if any, and the `name=value` cookie, empty when none was set.
 */
async function signIn(password: string, ip: string) {
  const response = await auth.handler(
    new Request(`${ORIGIN}/api/auth/sign-in/email`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: ORIGIN,
        "x-forwarded-for": `${ip}, 10.0.0.2`,
      },
      body: JSON.stringify({ email: "rey@example.com", password }),
    }),
  );
  const line = response.headers.getSetCookie().find((cookie) => cookie.startsWith(`${COOKIE}=`));
  const body = (await response.json().catch(() => ({}))) as { code?: string };
  return { status: response.status, code: body.code, cookie: line?.split(";")[0] ?? "" };
}

const principalOf = (cookie: string) => principalFromSession(new Headers({ cookie }), () => auth);

beforeAll(async () => {
  const user = await createAccount(
    { email: "rey@example.com", name: "Rey", password: "rey's own passphrase" },
    auth,
  );
  userId = user.id;
  memberId = (
    await db.member.create({ data: { name: "Rey", color: "teal", role: "adult", userId } })
  ).id;
});

afterAll(async () => {
  await db.$disconnect();
});

describe("a generated password", () => {
  it("ASVS 6.4.1: opens a session that can only change it, until it's changed", async () => {
    const { password } = await resetPassword(db, "rey@example.com", auth);
    const signedIn = await signIn(password, "203.0.113.20");
    expect(signedIn.status).toBe(200);
    expect(await principalOf(signedIn.cookie)).toEqual({
      kind: "user",
      userId,
      memberId: null,
      role: null,
    });

    await changeOwnPassword(
      db,
      { kind: "user", userId, memberId: null, role: null },
      new Headers({ cookie: signedIn.cookie }),
      { currentPassword: password, newPassword: "rey's newer passphrase" },
      { auth, limiter: new AttemptLimiter(5, 900) },
    );
    expect(await db.temporaryPassword.count({ where: { userId } })).toBe(0);
    expect(await principalOf(signedIn.cookie)).toEqual({
      kind: "user",
      userId,
      memberId,
      role: "adult",
    });
  });

  it("ASVS 6.4.1: no longer signs in after its day, nor does a session it opened resolve", async () => {
    const { password } = await resetPassword(db, "rey@example.com", auth);
    const opened = await signIn(password, "203.0.113.21");
    expect(opened.status).toBe(200);
    await db.temporaryPassword.update({
      where: { userId },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    expect(await principalOf(opened.cookie)).toBeNull();

    const sessions = await db.session.count({ where: { userId } });
    const late = await signIn(password, "203.0.113.22");
    expect(late.status).toBe(401);
    expect(late.code).toBe("PASSWORD_EXPIRED");
    // The session the sign-in made is gone again.
    expect(await db.session.count({ where: { userId } })).toBe(sessions);
    // A wrong password still says only that it's wrong.
    const wrong = await signIn("not the password at all", "203.0.113.23");
    expect(wrong).toMatchObject({ status: 401, code: "INVALID_EMAIL_OR_PASSWORD" });
  });

  it("is cleared by an admin choosing the password in Settings → Family", async () => {
    await resetPassword(db, "rey@example.com", auth);
    const admin = await db.member.create({ data: { name: "Ada", color: "coral", role: "admin" } });
    await setMemberLogin(
      db,
      auth,
      { kind: "user", userId: "user-ada", memberId: admin.id, role: "admin" },
      memberId,
      { email: "rey@example.com", password: "chosen by an admin" },
    );
    expect(await db.temporaryPassword.count({ where: { userId } })).toBe(0);
  });
});
