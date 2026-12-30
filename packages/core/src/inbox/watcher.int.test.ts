// watcher.int.test.ts: the inbox watcher against a real Postgres and a fake IMAP session, from reading messages in UID
// order to failures, recovery, and reconnecting.

// Covered: messages read past the last UID in order, a changed UIDVALIDITY, a message too large to download, one whose
// headers can't be stored, mail arriving while it waits, polling, failures and recovery, and reconnecting only when the
// settings change.
// The real session against GreenMail is in watcher-greenmail.int.test.ts.

import { readFileSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createSilentLogger } from "../logger";
import { deriveKey, encryptSecret } from "../crypto";
import { getDb } from "../db";
import { UnavailableError } from "../errors";
import type { MailSession, WaitingMessage } from "../integrations/imap/session";
import { MAX_MESSAGE_BYTES } from "./process";
import { backoffMs, checkMailboxOnce, InboxWatcher } from "./watcher";

const db = getDb();
const SECRET = "0123456789abcdef0123456789abcdef";
const fixture = (name: string) => readFileSync(new URL(`fixtures/${name}`, import.meta.url));

/** A mailbox on a fake server: its messages by UID, and a way to announce new mail to a waiting session. */
class FakeServer {
  uidValidity = 7n;
  idle = true;
  readonly messages = new Map<bigint, Buffer | number>();
  readonly downloads: bigint[] = [];
  opens = 0;
  #wake: (() => void) | null = null;

  /**
   * Puts a message in the folder, or only its size for one too large to download, and wakes a waiting session.
   *
   * @param uid - Its UID.
   * @param message - Its source, or its size alone.
   */
  deliver(uid: bigint, message: Buffer | number): void {
    this.messages.set(uid, message);
    this.#wake?.();
  }

  session(): MailSession {
    this.opens += 1;
    return {
      uidValidity: () => this.uidValidity,
      uidNext: () => Number([...this.messages.keys()].reduce((a, b) => (b > a ? b : a), 0n)) + 1,
      idle: this.idle,
      listAfter: (uid) =>
        Promise.resolve(
          [...this.messages.entries()]
            .filter(([key]) => key > uid)
            .sort(([a], [b]) => (a < b ? -1 : 1))
            .map(([key, value]): WaitingMessage => ({
              uid: key,
              size: typeof value === "number" ? value : value.length,
            })),
        ),
      download: (uid) => {
        this.downloads.push(uid);
        const value = this.messages.get(uid);
        return Promise.resolve(value === undefined || typeof value === "number" ? null : value);
      },
      wait: (ms, signal) =>
        new Promise<void>((resolve) => {
          const done = () => {
            clearTimeout(timer);
            this.#wake = null;
            resolve();
          };
          const timer = setTimeout(done, ms);
          this.#wake = done;
          signal.addEventListener("abort", done, { once: true });
        }),
      close: () => Promise.resolve(),
    };
  }
}

/**
 * Waits until a condition holds, for up to five seconds.
 *
 * @param check - The condition.
 */
async function until(check: () => Promise<boolean>): Promise<void> {
  for (let tries = 0; tries < 100; tries += 1) {
    if (await check()) return;
    await new Promise((resolve) => {
      setTimeout(resolve, 50);
    });
  }
  throw new Error("Timed out waiting");
}

/**
 * A stranger's message with headers of its own.
 *
 * @param headers - The headers that aren't ordinary.
 * @param headers.subject - Its subject.
 * @param headers.id - Its Message-ID.
 * @param headers.date - Its date.
 * @returns The message's source.
 */
function strangers(headers: { subject?: string; id?: string; date?: string }): Buffer {
  return Buffer.from(
    [
      "From: Stranger <offers@shop.example>",
      "To: family@example.com",
      `Subject: ${headers.subject ?? "Hello"}`,
      `Message-ID: ${headers.id ?? "<odd-1@shop.example>"}`,
      `Date: ${headers.date ?? "Fri, 23 Oct 2026 17:04:11 +0000"}`,
      "",
      "Hello",
    ].join("\r\n"),
  );
}

/**
 * Characters of three bytes each that don't compress away, past what a PostgreSQL index entry holds.
 *
 * @returns 990 of them, all different.
 */
function longId(): string {
  return Array.from({ length: 990 }, (_, index) => String.fromCodePoint(0x4e00 + index * 7)).join(
    "",
  );
}

const mailbox = () => db.inboxMailbox.findUniqueOrThrow({ where: { singleton: true } });

beforeAll(async () => {
  await db.household.create({ data: { name: "Rivera", timezone: "Europe/London" } });
});

beforeEach(async () => {
  await db.inboxMessage.deleteMany();
  await db.inboxMailbox.deleteMany();
  await db.inboxMailbox.create({
    data: {
      host: "imap.example.com",
      port: 993,
      security: "tls",
      username: "family@example.com",
      passwordEncrypted: encryptSecret(deriveKey(SECRET, "inbox-password"), "app-password"),
      uidValidity: 7n,
      lastUid: 10n,
    },
  });
});

afterAll(async () => {
  await db.$disconnect();
});

describe("checkMailboxOnce", () => {
  it("EML-1: reads the messages past the last UID, in UID order, saving each UID", async () => {
    const server = new FakeServer();
    server.messages.set(9n, fixture("from-member.eml"));
    server.messages.set(12n, fixture("with-invite.eml"));
    server.messages.set(11n, fixture("from-stranger.eml"));
    expect(await checkMailboxOnce(db, server.session())).toBe(2);
    expect(server.downloads).toEqual([11n, 12n]);
    expect((await mailbox()).lastUid).toBe(12n);
    const logged = await db.inboxMessage.findMany({ orderBy: { createdAt: "asc" } });
    expect(logged.map((row) => row.messageId)).toEqual([
      "<stranger-1@shop.example>",
      "<invite-1@example.org>",
    ]);
    // Read once: a second check finds nothing new.
    expect(await checkMailboxOnce(db, server.session())).toBe(0);
  });

  // A folder recreated, or renumbered by the server: its old UIDs mean nothing, and its history isn't imported.
  it("EML-1: starts again from the newest message when UIDVALIDITY changes, reading nothing", async () => {
    const server = new FakeServer();
    server.uidValidity = 8n;
    server.messages.set(3n, fixture("from-member.eml"));
    server.messages.set(4n, fixture("from-stranger.eml"));
    expect(await checkMailboxOnce(db, server.session())).toBe(0);
    expect(await mailbox()).toMatchObject({ uidValidity: 8n, lastUid: 4n });
    expect(server.downloads).toEqual([]);
  });

  // Issue #2121: PostgreSQL refused the log's row, and the row saying it failed, so the check threw before saving its
  // place, and one stranger's message kept every later one from being read.
  it.each([
    ["a NUL in its subject", { subject: "=?utf-8?B?SGkA?=" }, "ignored", "Hi"],
    ["a NUL in its Message-ID", { id: "<odd\u0000@shop.example>" }, "ignored", "Hello"],
    ["a date in the year 0", { date: "0000-01-01T00:00:00Z" }, "failed", ""],
    ["a Message-ID too long to index", { id: `<${longId()}@shop.example>` }, "failed", ""],
  ])("EML-1: gets past a stranger's message with %s", async (_what, odd, status, subject) => {
    const server = new FakeServer();
    server.messages.set(11n, strangers(odd));
    server.messages.set(12n, fixture("with-invite.eml"));

    expect(await checkMailboxOnce(db, server.session())).toBe(2);

    expect((await mailbox()).lastUid).toBe(12n);
    const logged = await db.inboxMessage.findMany({ orderBy: { createdAt: "asc" } });
    expect(logged).toHaveLength(2);
    expect(logged[0]).toMatchObject({ status, subject });
    expect(logged[1]).toMatchObject({ messageId: "<invite-1@example.org>" });
    expect(await checkMailboxOnce(db, server.session())).toBe(0);
  });

  it("EML-4: logs a message over 25 MB as failed without downloading it", async () => {
    const server = new FakeServer();
    server.messages.set(11n, MAX_MESSAGE_BYTES + 1);
    expect(await checkMailboxOnce(db, server.session())).toBe(1);
    expect(server.downloads).toEqual([]);
    expect(await db.inboxMessage.findFirst()).toMatchObject({ status: "failed" });
    expect((await mailbox()).lastUid).toBe(11n);
  });
});

describe("InboxWatcher", () => {
  it("EML-1: reads a message that arrives while it idles, within moments", async () => {
    const server = new FakeServer();
    const watcher = new InboxWatcher(db, createSilentLogger(), {
      secret: SECRET,
      openMailbox: () => Promise.resolve(server.session()),
    });
    watcher.start();
    try {
      await until(async () => (await mailbox()).lastCheckedAt !== null);
      server.deliver(11n, fixture("from-member.eml"));
      await until(async () => (await db.inboxMessage.count()) === 1);
      expect((await mailbox()).lastUid).toBe(11n);
    } finally {
      await watcher.stop();
    }
  });

  it("EML-1: checks every so often on a server without IDLE", async () => {
    const server = new FakeServer();
    server.idle = false;
    const watcher = new InboxWatcher(db, createSilentLogger(), {
      secret: SECRET,
      pollMs: 50,
      openMailbox: () => Promise.resolve(server.session()),
    });
    watcher.start();
    try {
      await until(async () => (await mailbox()).lastCheckedAt !== null);
      // Put in without waking anyone: only the next poll finds it.
      server.messages.set(11n, fixture("from-member.eml"));
      await until(async () => (await db.inboxMessage.count()) === 1);
    } finally {
      await watcher.stop();
    }
  });

  // A dropped connection or an unreachable server: the status shows why, the watcher backs off, and once the server
  // answers again the status clears.
  it("EML-1: records a failure, backs off, and recovers", async () => {
    const server = new FakeServer();
    let failing = true;
    const watcher = new InboxWatcher(db, createSilentLogger(), {
      secret: SECRET,
      backoffMs: () => 50,
      openMailbox: () =>
        failing
          ? Promise.reject(new UnavailableError("Unreachable", "inbox_unreachable"))
          : Promise.resolve(server.session()),
    });
    watcher.start();
    try {
      await until(async () => (await mailbox()).errorCode === "inbox_unreachable");
      expect((await mailbox()).failures).toBeGreaterThan(0);
      failing = false;
      await until(async () => (await mailbox()).errorCode === null);
      expect((await mailbox()).failures).toBe(0);
    } finally {
      await watcher.stop();
    }
  });

  // Its own status notices poke it too, and must not tear the session down; new settings must.
  it("EML-1: reconnects when the settings change, and only then", async () => {
    const server = new FakeServer();
    const watcher = new InboxWatcher(db, createSilentLogger(), {
      secret: SECRET,
      openMailbox: () => Promise.resolve(server.session()),
    });
    watcher.start();
    try {
      await until(async () => (await mailbox()).lastCheckedAt !== null);
      await watcher.poke();
      await new Promise((resolve) => {
        setTimeout(resolve, 100);
      });
      expect(server.opens).toBe(1);
      await db.inboxMailbox.updateMany({ data: { folder: "Lantern" } });
      await watcher.poke();
      await until(() => Promise.resolve(server.opens === 2));
    } finally {
      await watcher.stop();
    }
  });
});

describe("backoffMs", () => {
  it("EML-1: waits a minute, doubling up to an hour", () => {
    expect([1, 2, 3, 7, 20].map(backoffMs)).toEqual([
      60_000, 120_000, 240_000, 3_600_000, 3_600_000,
    ]);
  });
});
