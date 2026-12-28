// app-tokens.int.test.ts: the mobile app's sign-ins against the test database, with a real Better Auth login.

// A right password makes a token that resolves as the login; a wrong one, an unknown email, or a generated password
// makes none; guesses are limited per email; a person lists and revokes only their own; and a new password or an
// admin's reset signs the apps out, but for the app that changed its own password.

import { APP_TOKEN_PREFIX, Temporal } from "@app/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { resetPassword } from "../admin/admin";
import { createAccount } from "../auth/account";
import { createAuth } from "../auth/auth";
import { changeOwnPassword } from "../auth/password";
import { getDb } from "../db";
import { fromInstant } from "../db/dates";
import { AttemptLimiter } from "../devices/elevation";
import { ForbiddenError, UnauthenticatedError } from "../errors";
import type { Principal } from "../principal";
import {
  createAppToken,
  listOwnAppTokens,
  principalFromAppToken,
  revokeOwnAppToken,
} from "./app-tokens";

const db = getDb();
const auth = createAuth(db, {
  APP_BASE_URL: "http://localhost:3000",
  APP_SECRET_KEY: "0123456789abcdef0123456789abcdef",
});
const PASSWORD = "correct horse battery staple";
let user: { id: string; email: string };
let other: { id: string; email: string };
let principal: Principal;

/**
 * Signs an app in as Pat, with a limiter of its own so the tests don't share one.
 *
 * @param name - What the app calls the phone.
 * @returns The new sign-in with its token.
 */
const signIn = (name: string) =>
  createAppToken(
    db,
    { email: user.email, password: PASSWORD, name },
    { auth, limiter: new AttemptLimiter(5, 900) },
  );

/**
 * The principal a request with this token resolves to.
 *
 * @param token - The app token.
 * @returns The principal, or `null`.
 */
const resolve = (token: string) =>
  principalFromAppToken(new Headers({ authorization: `Bearer ${token}` }), () => db);

beforeAll(async () => {
  user = await createAccount({ email: "pat@example.com", name: "Pat", password: PASSWORD }, auth);
  other = await createAccount({ email: "sam@example.com", name: "Sam", password: PASSWORD }, auth);
  principal = { kind: "user", userId: user.id, memberId: null, role: null };
});

afterAll(async () => {
  await db.$disconnect();
});

describe("createAppToken", () => {
  it("APP-6: a right password makes a token that resolves as the login, whatever the email's case", async () => {
    const created = await createAppToken(
      db,
      { email: "PAT@example.com", password: PASSWORD, name: "Pat's iPhone" },
      { auth, limiter: new AttemptLimiter(5, 900) },
    );
    expect(created.token.startsWith(APP_TOKEN_PREFIX)).toBe(true);
    expect(created.name).toBe("Pat's iPhone");
    expect(await resolve(created.token)).toEqual(principal);
    const row = await db.appToken.findUniqueOrThrow({ where: { id: created.id } });
    // Stored hashed: the token itself is nowhere in the database.
    expect(row.tokenHash).not.toContain(created.token);
    expect(row.lastSeenAt).not.toBeNull();
  });

  it("refuses a wrong password and an unknown email alike, and makes nothing", async () => {
    const before = await db.appToken.count();
    const limiter = new AttemptLimiter(5, 900);
    for (const attempt of [
      { email: user.email, password: "wrong password" },
      { email: "nobody@example.com", password: PASSWORD },
    ]) {
      await expect(
        createAppToken(db, { ...attempt, name: "x" }, { auth, limiter }),
      ).rejects.toMatchObject({
        constructor: UnauthenticatedError,
        code: "invalid_credentials",
      });
    }
    expect(await db.appToken.count()).toBe(before);
  });

  it("stops a sixth try for an email within 15 minutes, even with the right password", async () => {
    const limiter = new AttemptLimiter(5, 900);
    const now = Temporal.Instant.from("2031-03-03T10:00:00Z");
    for (let attempt = 0; attempt < 5; attempt += 1) {
      await expect(
        createAppToken(
          db,
          { email: other.email, password: "nope", name: "x" },
          { auth, limiter, now },
        ),
      ).rejects.toBeInstanceOf(UnauthenticatedError);
    }
    await expect(
      createAppToken(
        db,
        { email: other.email, password: PASSWORD, name: "x" },
        { auth, limiter, now },
      ),
    ).rejects.toMatchObject({ constructor: ForbiddenError, code: "rate_limited" });
  });

  it("makes none with a password the CLI generated, still to change or past its day", async () => {
    const limiter = new AttemptLimiter(10, 900);
    const { password } = await resetPassword(db, other.email, auth);
    const attempt = () =>
      createAppToken(db, { email: other.email, password, name: "x" }, { auth, limiter });
    await expect(attempt()).rejects.toMatchObject({ code: "password_change_required" });
    await db.temporaryPassword.update({
      where: { userId: other.id },
      data: { expiresAt: fromInstant(Temporal.Instant.from("2020-01-01T00:00:00Z")) },
    });
    await expect(attempt()).rejects.toMatchObject({ code: "password_expired" });
  });
});

describe("principalFromAppToken", () => {
  it("ignores a request without a bearer token that looks like an app's", async () => {
    expect(await principalFromAppToken(new Headers(), () => db)).toBeNull();
    expect(await resolve("some-other-token")).toBeNull();
    expect(await resolve(`${APP_TOKEN_PREFIX}unknown`)).toBeNull();
  });
});

describe("listing and revoking", () => {
  it("APP-6: lists a person's own, newest first, and a revoked one stops working at once", async () => {
    const first = await signIn("First phone");
    const second = await signIn("Second phone");
    const listed = (await listOwnAppTokens(db, principal)).map((token) => token.id);
    expect(listed.indexOf(second.id)).toBeLessThan(listed.indexOf(first.id));
    expect(JSON.stringify(await listOwnAppTokens(db, principal))).not.toContain(APP_TOKEN_PREFIX);

    await revokeOwnAppToken(db, principal, first.id);
    expect(await resolve(first.token)).toBeNull();
    expect(await resolve(second.token)).not.toBeNull();
    expect((await listOwnAppTokens(db, principal)).map((token) => token.id)).not.toContain(
      first.id,
    );
    // Again changes nothing, and someone else's revoke can't reach it.
    await revokeOwnAppToken(db, principal, first.id);
    await revokeOwnAppToken(
      db,
      { kind: "user", userId: other.id, memberId: null, role: null },
      second.id,
    );
    expect(await resolve(second.token)).not.toBeNull();
  });

  it("is never a display's", async () => {
    const display: Principal = {
      kind: "device",
      deviceId: "d",
      permissions: { editEvents: false, editLists: false },
    };
    await expect(listOwnAppTokens(db, display)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(revokeOwnAppToken(db, display, "x")).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe("signing apps out with the password", () => {
  it("a new password keeps the app that changed it and signs out the others", async () => {
    const asking = await signIn("Asking phone");
    const elsewhere = await signIn("Other phone");
    await changeOwnPassword(
      db,
      principal,
      new Headers({ authorization: `Bearer ${asking.token}` }),
      { currentPassword: PASSWORD, newPassword: "a much better passphrase" },
      { auth, limiter: new AttemptLimiter(5, 900) },
    );
    expect(await resolve(asking.token)).not.toBeNull();
    expect(await resolve(elsewhere.token)).toBeNull();
  });

  it("an admin's reset signs every app of the login out", async () => {
    const token = await db.appToken.findFirstOrThrow({
      where: { userId: user.id, revokedAt: null },
    });
    await resetPassword(db, user.email, auth);
    expect(await db.appToken.findUniqueOrThrow({ where: { id: token.id } })).toMatchObject({
      revokedAt: expect.any(Date) as unknown,
    });
  });
});
