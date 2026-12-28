// password.int.test.ts: changing your own password against the test database, through Better Auth's own sessions.

// The browser that asked keeps its session and the person's others end; the old password stops working and the new
// one signs in; a wrong current password changes nothing; guesses are limited per login; a display can't; and Better
// Auth's own /change-password answers 404, so there's one way in.

import { Temporal } from "@app/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getDb } from "../db";
import { AttemptLimiter } from "../devices/elevation";
import { ConflictError, ForbiddenError, ValidationFailedError } from "../errors";
import type { Principal } from "../principal";
import { createAccount } from "./account";
import { createAuth } from "./auth";
import { changeOwnPassword } from "./password";
import { principalFromSession } from "./session";

const db = getDb();
const ORIGIN = "http://localhost:3000";
const auth = createAuth(db, {
  APP_BASE_URL: ORIGIN,
  APP_SECRET_KEY: "0123456789abcdef0123456789abcdef",
});
const OLD = "correct horse battery staple";
const NEW = "a much better passphrase";
const now = Temporal.Instant.from("2031-03-03T10:00:00Z");
let user: { id: string; email: string };
let principal: Principal;

/**
 * Signs in and returns the session cookie, as a browser would keep it.
 *
 * @param password - The attempt.
 * @returns The response and its `name=value` cookie, empty when none was set.
 */
async function signIn(password: string): Promise<{ status: number; cookie: string }> {
  const response = await auth.handler(
    new Request(`${ORIGIN}/api/auth/sign-in/email`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: ORIGIN },
      body: JSON.stringify({ email: user.email, password }),
    }),
  );
  const line = response.headers
    .getSetCookie()
    .find((cookie) => cookie.startsWith("lantern.session_token="));
  return { status: response.status, cookie: line?.split(";")[0] ?? "" };
}

const resolves = async (cookie: string) =>
  (await principalFromSession(new Headers({ cookie }), () => auth)) !== null;

beforeAll(async () => {
  user = await createAccount({ email: "pat@example.com", name: "Pat", password: OLD }, auth);
  principal = { kind: "user", userId: user.id, memberId: null, role: null };
});

afterAll(async () => {
  await db.$disconnect();
});

describe("changeOwnPassword", () => {
  it("ASVS 6.2.2: keeps this browser signed in, ends the others, and swaps the password", async () => {
    const here = (await signIn(OLD)).cookie;
    const there = (await signIn(OLD)).cookie;
    await changeOwnPassword(
      db,
      principal,
      new Headers({ cookie: here }),
      { currentPassword: OLD, newPassword: NEW },
      { auth, now, limiter: new AttemptLimiter(5, 900) },
    );
    expect(await resolves(here)).toBe(true);
    expect(await resolves(there)).toBe(false);
    // The third sign-in of this file, the last Better Auth allows a client in 10 seconds; the new password is checked
    // against the stored hash instead of a fourth.
    expect((await signIn(OLD)).status).toBe(401);
    const { password } = await db.account.findFirstOrThrow({ where: { userId: user.id } });
    const context = await auth.$context;
    expect(await context.password.verify({ hash: password ?? "", password: NEW })).toBe(true);
    // The whole shape, since Getting started's password step reads the row by it (onboarding/steps.ts).
    expect(
      await db.auditLog.count({
        where: { action: "user.change_password", entity: "user", entityId: user.id },
      }),
    ).toBe(1);
  });

  // Reminders go to every subscription whose prefs want them, signed in or not, so a lost phone kept getting the
  // family's pushes after the change meant to cut it off (#1352).
  it("drops the person's other browsers' notifications, keeping this one's", async () => {
    const keys = { p256dh: "key", auth: "secret" };
    for (const endpoint of ["https://push.example/here", "https://push.example/lost"]) {
      await db.pushSubscription.create({ data: { userId: user.id, endpoint, keys } });
    }
    await changeOwnPassword(
      db,
      principal,
      new Headers(),
      { currentPassword: NEW, newPassword: OLD, pushEndpoint: "https://push.example/here" },
      { auth, now, limiter: new AttemptLimiter(5, 900) },
    );
    const left = await db.pushSubscription.findMany({ where: { userId: user.id } });
    expect(left.map((row) => row.endpoint)).toEqual(["https://push.example/here"]);
    // Back as it was, for the tests below.
    await changeOwnPassword(
      db,
      principal,
      new Headers(),
      { currentPassword: OLD, newPassword: NEW },
      { auth, now, limiter: new AttemptLimiter(5, 900) },
    );
    expect(await db.pushSubscription.count({ where: { userId: user.id } })).toBe(0);
  });

  it("ASVS 6.2.3: a wrong current password changes nothing", async () => {
    const before = await db.account.findFirstOrThrow({ where: { userId: user.id } });
    await expect(
      changeOwnPassword(
        db,
        principal,
        new Headers(),
        { currentPassword: OLD, newPassword: "yet another passphrase" },
        { auth, now, limiter: new AttemptLimiter(5, 900) },
      ),
    ).rejects.toThrow(ValidationFailedError);
    const after = await db.account.findFirstOrThrow({ where: { userId: user.id } });
    expect(after.password).toBe(before.password);
  });

  it("ASVS 6.2.4: refuses a common new password and keeps the old one", async () => {
    const before = await db.account.findFirstOrThrow({ where: { userId: user.id } });
    await expect(
      changeOwnPassword(
        db,
        principal,
        new Headers(),
        { currentPassword: NEW, newPassword: "Football" },
        { auth, now, limiter: new AttemptLimiter(5, 900) },
      ),
    ).rejects.toMatchObject({ code: "common_password" });
    const after = await db.account.findFirstOrThrow({ where: { userId: user.id } });
    expect(after.password).toBe(before.password);
  });

  it("stops guessing after five tries in 15 minutes, right password or not", async () => {
    const limiter = new AttemptLimiter(5, 900);
    const attempt = () =>
      changeOwnPassword(
        db,
        principal,
        new Headers(),
        { currentPassword: "a guess at it", newPassword: "whatever it is" },
        { auth, now, limiter },
      );
    for (let guess = 0; guess < 5; guess += 1) {
      await expect(attempt()).rejects.toMatchObject({ code: "wrong_password" });
    }
    await expect(attempt()).rejects.toMatchObject({ code: "rate_limited" });
    await expect(
      changeOwnPassword(
        db,
        principal,
        new Headers(),
        { currentPassword: NEW, newPassword: "whatever it is" },
        { auth, now, limiter },
      ),
    ).rejects.toThrow(ForbiddenError);
  });

  it("is a signed-in person's own: never a display's, and not a login without a password", async () => {
    const display: Principal = {
      kind: "device",
      deviceId: "display-1",
      permissions: { editEvents: true, editLists: true },
    };
    const body = { currentPassword: NEW, newPassword: "whatever it is" };
    await expect(changeOwnPassword(db, display, new Headers(), body, { auth })).rejects.toThrow(
      ForbiddenError,
    );
    const bare = await db.user.create({
      data: { id: "user-bare", name: "Bare", email: "bare@example.com" },
    });
    await expect(
      changeOwnPassword(
        db,
        { kind: "user", userId: bare.id, memberId: null, role: null },
        new Headers(),
        body,
        { auth },
      ),
    ).rejects.toThrow(ConflictError);
  });

  it("leaves Better Auth's own /change-password switched off", async () => {
    const response = await auth.handler(
      new Request(`${ORIGIN}/api/auth/change-password`, {
        method: "POST",
        headers: { "content-type": "application/json", origin: ORIGIN },
        body: JSON.stringify({ currentPassword: NEW, newPassword: "whatever it is" }),
      }),
    );
    expect(response.status).toBe(404);
  });
});
