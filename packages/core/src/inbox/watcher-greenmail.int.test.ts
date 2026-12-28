// watcher-greenmail.int.test.ts: the inbox watcher on the real IMAP session, against the test stack's GreenMail: mail
// read within moments while it idles, and a dropped connection recovered.

import { readFileSync } from "node:fs";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { createSilentLogger } from "../logger";
import { deriveKey, encryptSecret } from "../crypto";
import { getDb } from "../db";
import {
  createTestFolder,
  deliverTestMessage,
  openDroppingLink,
  type DroppingLink,
} from "./test-support";
import { InboxWatcher } from "./watcher";

const db = getDb();
const SECRET = "0123456789abcdef0123456789abcdef";
const fixture = (name: string) => readFileSync(new URL(`fixtures/${name}`, import.meta.url));

/**
 * Waits until a condition holds, for up to ten seconds.
 *
 * @param check - The condition.
 */
async function until(check: () => Promise<boolean>): Promise<void> {
  for (let tries = 0; tries < 200; tries += 1) {
    if (await check()) return;
    await new Promise((resolve) => {
      setTimeout(resolve, 50);
    });
  }
  throw new Error("Timed out waiting");
}

/**
 * Gives the watcher a moment to go from its check into IDLE, so a delivery tests the IDLE rather than the check.
 *
 * @returns A promise that resolves after 300 ms.
 */
async function settle(): Promise<void> {
  await new Promise((resolve) => {
    setTimeout(resolve, 300);
  });
}

const mailbox = () => db.inboxMailbox.findUniqueOrThrow({ where: { singleton: true } });

let link: DroppingLink | null = null;
let watcher: InboxWatcher | null = null;

/**
 * Saves the mailbox as a new folder of the test mailbox, reached through a link the test can cut, and starts a
 * watcher on it. The stored UIDVALIDITY is none the folder has, so the first check starts at its newest message, as
 * connecting does.
 *
 * @returns The folder's name.
 */
async function startWatching(): Promise<string> {
  const folder = await createTestFolder();
  link = await openDroppingLink(folder);
  const { settings } = link;
  await db.inboxMailbox.create({
    data: {
      host: settings.host,
      port: settings.port,
      security: settings.security,
      username: settings.username,
      passwordEncrypted: encryptSecret(deriveKey(SECRET, "inbox-password"), settings.password),
      folder,
      uidValidity: 0n,
      lastUid: 0n,
    },
  });
  watcher = new InboxWatcher(db, createSilentLogger(), { secret: SECRET, backoffMs: () => 100 });
  watcher.start();
  await until(async () => (await mailbox()).lastCheckedAt !== null);
  await settle();
  return folder;
}

beforeAll(async () => {
  await db.household.create({ data: { name: "Rivera", timezone: "Europe/London" } });
});

afterEach(async () => {
  await watcher?.stop();
  await link?.close();
  watcher = null;
  link = null;
  await db.inboxMessage.deleteMany();
  await db.inboxMailbox.deleteMany();
});

afterAll(async () => {
  await db.$disconnect();
});

describe("InboxWatcher on GreenMail", () => {
  it("EML-1: reads a message delivered while it idles, within seconds", async () => {
    const folder = await startWatching();
    await deliverTestMessage(folder, fixture("from-member.eml"));
    await until(async () => (await db.inboxMessage.count()) === 1);
    expect(await db.inboxMessage.findFirst()).toMatchObject({
      messageId: "<member-1@example.com>",
    });
    expect((await mailbox()).lastUid).toBe(1n);
  });

  // The server or the network cutting the session: the watcher says so, reconnects after its backoff, and reads what
  // arrived meanwhile, once.
  it("EML-1: recovers from a dropped connection and reads what arrived meanwhile", async () => {
    const folder = await startWatching();
    link?.drop();
    await until(async () => (await mailbox()).failures > 0);
    await deliverTestMessage(folder, fixture("from-stranger.eml"));
    await until(async () => (await db.inboxMessage.count()) === 1);
    await until(async () => (await mailbox()).errorCode === null);
    expect(await mailbox()).toMatchObject({ failures: 0, lastUid: 1n });
    // Idling again on the new session: the next message comes through too.
    await settle();
    await deliverTestMessage(folder, fixture("with-invite.eml"));
    await until(async () => (await db.inboxMessage.count()) === 2);
  });
});
