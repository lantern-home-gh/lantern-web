// connection.int.test.ts: connecting the household's mailbox against a real Postgres, with the IMAP check
// faked: where the watcher starts, when the stored password is reused, a failed test saving nothing, and disconnecting.

// The password must never leave the server: the audit log, the notices' rows, and every view are checked for it.

import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { decryptSecret, deriveKey } from "../crypto";
import { getDb } from "../db";
import { ForbiddenError, UnavailableError, ValidationFailedError } from "../errors";
import type { CheckMailbox, MailboxCheck, MailboxSettings } from "../integrations/imap/client";
import type { Principal } from "../principal";
import { connectInbox, disconnectInbox, getInboxConnection } from "./connection";

const SECRET = "0123456789abcdef0123456789abcdef";
const PASSWORD = "app-password-4f9c";
const MAILBOX = {
  host: "imap.example.com",
  port: 993,
  security: "tls" as const,
  username: "family@example.com",
  folder: "INBOX",
  extraSenders: ["school@example.org"],
};

const db = getDb();
let admin: Principal = { kind: "anonymous" };
let adult: Principal = { kind: "anonymous" };
/** What the fake server's folder holds, and every login it saw. */
let folder: MailboxCheck = { uidValidity: 1n, uidNext: 1, idle: true };
const logins: MailboxSettings[] = [];

const check: CheckMailbox = (settings) => {
  logins.push(settings);
  return Promise.resolve(folder);
};
const deps = { check, secret: SECRET };

beforeAll(async () => {
  await db.household.create({ data: { name: "Rivera", timezone: "Europe/London" } });
  const sam = await db.member.create({ data: { name: "Sam", color: "mint", role: "admin" } });
  const ana = await db.member.create({ data: { name: "Ana", color: "rose", role: "adult" } });
  admin = { kind: "user", userId: "user-sam", memberId: sam.id, role: "admin" };
  adult = { kind: "user", userId: "user-ana", memberId: ana.id, role: "adult" };
});

beforeEach(async () => {
  await db.inboxMailbox.deleteMany();
  logins.length = 0;
  folder = { uidValidity: 7n, uidNext: 42, idle: true };
});

afterAll(async () => {
  await db.$disconnect();
});

/**
 * The stored row's watcher state and decrypted password.
 *
 * @returns Where the watcher reads from, and the password.
 */
async function stored() {
  const row = await db.inboxMailbox.findUniqueOrThrow({ where: { singleton: true } });
  const password = decryptSecret(deriveKey(SECRET, "inbox-password"), row.passwordEncrypted);
  return { uidValidity: row.uidValidity, lastUid: row.lastUid, password };
}

describe("connectInbox", () => {
  it("EML-1: is for admins only", async () => {
    const attempt = connectInbox(db, adult, { ...MAILBOX, password: PASSWORD }, deps);
    await expect(attempt).rejects.toBeInstanceOf(ForbiddenError);
    await expect(getInboxConnection(db, adult)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(disconnectInbox(db, adult)).rejects.toBeInstanceOf(ForbiddenError);
    expect(logins).toEqual([]);
  });

  it("EML-1: saves a mailbox that logs in, its password encrypted, and starts at its newest message", async () => {
    const view = await connectInbox(db, admin, { ...MAILBOX, password: PASSWORD }, deps);
    expect(view).toEqual({ ...MAILBOX, lastCheckedAt: null, errorCode: null });
    expect(logins).toEqual([{ ...MAILBOX, password: PASSWORD }]);
    // Connecting doesn't import the mailbox's history: the watcher reads only what arrives after UID 41.
    expect(await stored()).toEqual({ uidValidity: 7n, lastUid: 41n, password: PASSWORD });
    const row = await db.inboxMailbox.findUniqueOrThrow({ where: { singleton: true } });
    expect(row.passwordEncrypted).not.toContain(PASSWORD);
    expect(await getInboxConnection(db, admin)).toEqual(view);
  });

  it("EML-1: keeps the stored password and the watcher's place when only the senders change", async () => {
    await connectInbox(db, admin, { ...MAILBOX, password: PASSWORD }, deps);
    // The watcher has read on since.
    await db.inboxMailbox.update({ where: { singleton: true }, data: { lastUid: 45n } });
    folder = { uidValidity: 7n, uidNext: 50, idle: true };
    const view = await connectInbox(db, admin, { ...MAILBOX, extraSenders: [] }, deps);
    expect(view.extraSenders).toEqual([]);
    expect(logins.at(-1)?.password).toBe(PASSWORD);
    // Not moved on to 49: messages 46 to 49 arrived meanwhile and are still to be read.
    expect(await stored()).toEqual({ uidValidity: 7n, lastUid: 45n, password: PASSWORD });
  });

  it("EML-1: starts again at the newest message for another folder or a changed UIDVALIDITY", async () => {
    await connectInbox(db, admin, { ...MAILBOX, password: PASSWORD }, deps);
    folder = { uidValidity: 7n, uidNext: 9, idle: true };
    await connectInbox(db, admin, { ...MAILBOX, folder: "Lantern" }, deps);
    expect(await stored()).toMatchObject({ uidValidity: 7n, lastUid: 8n });
    folder = { uidValidity: 8n, uidNext: 3, idle: true };
    await connectInbox(db, admin, { ...MAILBOX, folder: "Lantern" }, deps);
    expect(await stored()).toMatchObject({ uidValidity: 8n, lastUid: 2n });
  });

  // The stored password goes only to the server, port, security, and login it was entered for, so a request from an
  // admin's session alone can't send it elsewhere, or send it in the clear.
  it("EML-1: needs the password again for another server, port, security, or login", async () => {
    await connectInbox(db, admin, { ...MAILBOX, password: PASSWORD }, deps);
    logins.length = 0;
    for (const change of [
      { host: "imap.attacker.example" },
      { port: 143 },
      { security: "none" as const },
      { username: "someone@example.com" },
    ]) {
      const attempt = connectInbox(db, admin, { ...MAILBOX, ...change }, deps);
      await expect(attempt).rejects.toMatchObject({ code: "password_required" });
    }
    expect(logins).toEqual([]);
  });

  it("EML-1: saves nothing when the test fails, and says why", async () => {
    const refusing: CheckMailbox = () =>
      Promise.reject(new UnavailableError("Lantern couldn't log in.", "inbox_unauthorized"));
    const attempt = connectInbox(
      db,
      admin,
      { ...MAILBOX, password: "wrong" },
      { ...deps, check: refusing },
    );
    await expect(attempt).rejects.toBeInstanceOf(ValidationFailedError);
    await expect(attempt).rejects.toMatchObject({ code: "inbox_unauthorized" });
    expect(await db.inboxMailbox.count()).toBe(0);
    await expect(connectInbox(db, admin, MAILBOX, deps)).rejects.toMatchObject({
      code: "password_required",
    });
  });

  it("EML-1: audits connecting and disconnecting without the password", async () => {
    await connectInbox(db, admin, { ...MAILBOX, password: PASSWORD }, deps);
    await disconnectInbox(db, admin);
    // Repeatable: a second disconnect finds nothing and audits nothing.
    await disconnectInbox(db, admin);
    expect(await db.inboxMailbox.count()).toBe(0);
    expect(await getInboxConnection(db, admin)).toBeNull();
    const audits = await db.auditLog.findMany({
      where: { entity: "inbox_mailbox" },
      orderBy: { createdAt: "asc" },
    });
    expect(audits.map((audit) => audit.action).slice(-2)).toEqual([
      "inbox.connect",
      "inbox.disconnect",
    ]);
    expect(JSON.stringify(audits)).not.toContain(PASSWORD);
  });
});
