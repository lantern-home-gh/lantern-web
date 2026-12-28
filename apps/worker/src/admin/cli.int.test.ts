// cli.int.test.ts: lantern-admin's commands against a real database: the setup token before setup and none after; the
// demo seed printing its login once; a password reset that signs in, ends the old sessions, and lasts a day.

// Clearing and setting PINs by name, an adult's or admin's only, announced to displays; and the usage and refusal exit
// codes.

process.env.APP_BASE_URL = "http://localhost:3000";
process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";

import {
  ChangeListener,
  createAuth,
  createLogger,
  getDb,
  verifyPin,
  type ChangeSubscriber,
} from "@app/core";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { runAdmin } from "./cli";

const db = getDb();
const env = {
  APP_BASE_URL: "http://localhost:3000",
  APP_SECRET_KEY: "0123456789abcdef0123456789abcdef",
};
const auth = createAuth(db, env);

/**
 * Runs a command and keeps what it writes.
 *
 * @param argv - The arguments.
 * @returns The exit code and the lines on each stream.
 */
async function admin(...argv: string[]) {
  const out: string[] = [];
  const err: string[] = [];
  const code = await runAdmin(
    argv,
    { out: (line) => out.push(line), err: (line) => err.push(line) },
    { db, auth, env },
  );
  return { code, out: out.join("\n"), err: err.join("\n") };
}

// The worker doesn't depend on @app/shared, so the notice's type comes from the listener's.
const notices: Parameters<ChangeSubscriber["onChange"]>[0][] = [];
let listener: ChangeListener;

beforeAll(async () => {
  listener = new ChangeListener({
    connectionString: process.env.DATABASE_URL ?? "",
    logger: createLogger("admin-cli-test"),
  });
  listener.subscribe({ onChange: (notice) => notices.push(notice), onReset: () => undefined });
  await listener.start();
});

afterAll(async () => {
  await listener.stop();
  await db.$disconnect();
});

// Seeding draws every demo photo and hashes two logins: slower than a unit of work on a busy CI runner (as #637).
describe("lantern-admin", { timeout: 30_000 }, () => {
  it("prints the same setup token while setup is pending", async () => {
    const first = await admin("setup-token");
    expect(first.code).toBe(0);
    expect(first.out).toMatch(/^[A-Za-z0-9_-]{20,}$/);
    expect((await admin("setup-token")).out).toBe(first.out);
  });

  it("loads the demo household once, printing its login, and has no setup token afterwards", async () => {
    const seeded = await admin("seed");
    expect(seeded.code).toBe(0);
    const password = /password: (\S+)/.exec(seeded.out)?.[1];
    expect(password).toBeDefined();
    expect(seeded.out.split(password ?? "")).toHaveLength(2);
    expect(seeded.out).toMatch(/PIN: +\d{4}/);
    const r1 = await admin("seed");
    expect(r1.code).toBe(1);
    expect(r1.err).toContain("already has a household");
    expect(await admin("setup-token")).toMatchObject({ code: 1 });
  });

  it("resets a password: the new one signs in, and the old sessions end", async () => {
    const before = await auth.api
      .signInEmail({ body: { email: "alex@example.com", password: "wrong-password-x" } })
      .catch(() => null);
    expect(before).toBeNull();
    const reset = await admin("reset-password", "--email", "Alex@Example.com");
    expect(reset.code).toBe(0);
    const password = /: (\S+)$/m.exec(reset.out)?.[1] ?? "";
    const signedIn = await auth.api.signInEmail({ body: { email: "alex@example.com", password } });
    expect(signedIn.token).toEqual(expect.any(String));
    // ASVS 6.4.1: the generated password works for a day, and only to choose a new one.
    expect(reset.out).toContain("It works until");
    const temporary = await db.temporaryPassword.findFirstOrThrow({
      where: { user: { email: "alex@example.com" } },
    });
    const hours = (temporary.expiresAt.getTime() - Date.now()) / 3_600_000;
    expect(hours).toBeGreaterThan(23.9);
    expect(hours).toBeLessThanOrEqual(24);
    const again = await admin("reset-password", "--email", "alex@example.com");
    const sessions = await db.session.count({ where: { user: { email: "alex@example.com" } } });
    expect(again.code).toBe(0);
    expect(sessions).toBe(0);
    expect(await admin("reset-password", "--email", "nobody@example.com")).toMatchObject({
      code: 1,
    });
  });

  // set-pin wrote the PIN without a notice, so displays offered the member only after a refetch, and it gave a child a
  // PIN, which the Family screen refuses since a PIN lends a display its holder's role (#1343).
  it("clears a lockout and sets an adult's PIN by name, announcing it, refusing a child and a PIN that isn't 4 to 6 digits", async () => {
    const alex = await db.member.findFirstOrThrow({ where: { name: "Alex" } });
    await db.memberPin.update({
      where: { memberId: alex.id },
      data: { failedAttempts: 5, lockedUntil: new Date(Date.now() + 60_000) },
    });
    expect(await admin("clear-pin-lockout", "--member", "alex")).toMatchObject({ code: 0 });
    expect(await db.memberPin.findUniqueOrThrow({ where: { memberId: alex.id } })).toMatchObject({
      failedAttempts: 0,
      lockedUntil: null,
    });

    expect(await admin("set-pin", "--member", "Sam", "--pin", "1357")).toMatchObject({ code: 0 });
    const sam = await db.member.findFirstOrThrow({
      where: { name: "Sam" },
      include: { pin: true },
    });
    expect(await verifyPin("1357", sam.pin?.pinHash ?? "")).toBe(true);
    await vi.waitFor(() => {
      expect(notices).toContainEqual({ entities: ["member"], ids: [sam.id] });
    });
    const random = await admin("set-pin", "--member", "Alex");
    const pin = /is now (\d{4})\./.exec(random.out)?.[1] ?? "";
    const alexPin = await db.memberPin.findUniqueOrThrow({ where: { memberId: alex.id } });
    expect(await verifyPin(pin, alexPin.pinHash)).toBe(true);

    const child = await admin("set-pin", "--member", "Maya", "--pin", "2468");
    expect(child).toMatchObject({ code: 1 });
    expect(child.err).toContain("Only adults and admins have a PIN");
    const maya = await db.member.findFirstOrThrow({
      where: { name: "Maya" },
      include: { pin: true },
    });
    expect(maya.pin).toBeNull();
    expect(await admin("set-pin", "--member", "Sam", "--pin", "12")).toMatchObject({ code: 1 });
    expect(await admin("clear-pin-lockout", "--member", "Nobody")).toMatchObject({ code: 1 });
    // Audited as the system, never with the PIN.
    const audit = await db.auditLog.findFirstOrThrow({ where: { action: "member.set_pin" } });
    expect(audit).toMatchObject({ actor: "system", diff: {} });
  });

  it("explains its usage", async () => {
    expect(await admin()).toMatchObject({ code: 2 });
    const r2 = await admin("help");
    expect(r2.code).toBe(0);
    expect(r2.out).toContain("Usage: lantern-admin");
    const r3 = await admin("frobnicate");
    expect(r3.code).toBe(2);
    expect(r3.err).toContain("Unknown command");
    expect(await admin("set-pin", "--member")).toMatchObject({ code: 2 });
    expect(await admin("reset-password")).toMatchObject({ code: 2 });
  });
});
