// process.int.test.ts: processing the inbox's messages against a real Postgres, from hand-made .eml fixtures: the
// allowlist, repeats, calendar parts, a message without a Message-ID, failures, and reading the log.

import { readFileSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { getDb } from "../db";
import { ForbiddenError } from "../errors";
import type { Principal } from "../principal";
import { INBOX_PAGE_SIZE, listInboxMessages } from "./messages";
import { allowedSenders, MAX_MESSAGE_BYTES, processMessage, type ApplyCalendar } from "./process";

const db = getDb();
const source = { uidValidity: 7n, uid: 12n };
let admin: Principal = { kind: "anonymous" };
let adult: Principal = { kind: "anonymous" };

/**
 * A fixture's bytes (fixtures/README.md).
 *
 * @param name - The file in fixtures/.
 * @returns The message.
 */
function fixture(name: string): Buffer {
  return readFileSync(new URL(`fixtures/${name}`, import.meta.url));
}

beforeAll(async () => {
  await db.household.create({ data: { name: "Rivera", timezone: "Europe/London" } });
  await db.user.create({ data: { id: "user-sam", email: "sam@example.com", name: "Sam" } });
  await db.user.create({ data: { id: "user-old", email: "old@example.com", name: "Old" } });
  const sam = await db.member.create({
    data: { name: "Sam", color: "mint", role: "admin", userId: "user-sam" },
  });
  const ana = await db.member.create({ data: { name: "Ana", color: "rose", role: "adult" } });
  // Deactivated: their login no longer sends to the inbox.
  await db.member.create({
    data: { name: "Old", color: "sky", role: "adult", userId: "user-old", active: false },
  });
  await db.inboxMailbox.create({
    data: {
      host: "imap.example.com",
      port: 993,
      security: "tls",
      username: "family@example.com",
      passwordEncrypted: "v1.not-used-here",
      extraSenders: ["school@example.org"],
      uidValidity: 7n,
      lastUid: 0n,
    },
  });
  admin = { kind: "user", userId: "user-sam", memberId: sam.id, role: "admin" };
  adult = { kind: "user", userId: "user-ana", memberId: ana.id, role: "adult" };
});

beforeEach(async () => {
  await db.inboxMessage.deleteMany();
});

afterAll(async () => {
  await db.$disconnect();
});

describe("allowedSenders", () => {
  it("EML-2: allows active members' logins and the extra senders, lowercase", async () => {
    expect(await allowedSenders(db)).toEqual(new Set(["sam@example.com", "school@example.org"]));
  });
});

describe("processMessage", () => {
  it("EML-2: logs a member's message, matching the address whatever its case", async () => {
    const id = await processMessage(db, fixture("from-member.eml"), source);
    const row = await db.inboxMessage.findUniqueOrThrow({ where: { id: id ?? "" } });
    expect(row).toMatchObject({
      messageId: "<member-1@example.com>",
      fromAddress: "sam@example.com",
      subject: "Swimming moved to Thursday",
      status: "logged",
      actions: [],
    });
    expect(row.receivedAt.toISOString()).toBe("2026-10-23T17:04:11.000Z");
  });

  // Nothing of a message from a stranger is acted on: its invite would otherwise put their event in the calendar.
  it("EML-2: ignores a sender not on the allowlist without reading its calendar part", async () => {
    const applied: string[] = [];
    const applyCalendar: ApplyCalendar = (_tx, calendar) => {
      applied.push(calendar);
      return Promise.resolve([]);
    };
    await processMessage(db, fixture("from-stranger.eml"), source, { applyCalendar });
    expect(applied).toEqual([]);
    expect(await db.inboxMessage.findFirstOrThrow()).toMatchObject({
      fromAddress: "deals@shop.example",
      status: "ignored",
      actions: [{ kind: "error", message: "Not an allowed sender." }],
    });
  });

  // The From header is the forger's to write: the provider's verdict on top outweighs the one the forger put below it,
  // and the forged invite is never read.
  it("EML-2: ignores a member's address whose provider says DMARC failed", async () => {
    const applied: string[] = [];
    const applyCalendar: ApplyCalendar = (_tx, calendar) => {
      applied.push(calendar);
      return Promise.resolve([]);
    };
    await processMessage(db, fixture("forged-member.eml"), source, { applyCalendar });
    expect(applied).toEqual([]);
    expect(await db.inboxMessage.findFirstOrThrow()).toMatchObject({
      fromAddress: "sam@example.com",
      status: "ignored",
      actions: [{ kind: "error", message: expect.stringContaining("forged") as unknown }],
    });
  });

  it("EML-2: reads a member's message whose provider says DMARC passed", async () => {
    await processMessage(db, fixture("verified-member.eml"), source);
    expect(await db.inboxMessage.findFirstOrThrow()).toMatchObject({
      fromAddress: "sam@example.com",
      status: "logged",
    });
  });

  // A member's address beside a stranger's would otherwise pass as the member's, since only the first was matched.
  it("EML-2: ignores a From with several addresses, even when the first is a member's", async () => {
    const raw = fixture("from-member.eml")
      .toString("utf8")
      .replace("From: Sam Rivera <Sam@Example.com>", "From: Sam@Example.com, deals@shop.example");
    await processMessage(db, Buffer.from(raw), source);
    expect(await db.inboxMessage.findFirstOrThrow()).toMatchObject({ status: "ignored" });
  });

  it("EML-3: hands an allowed message's calendar part to the invite handler, in the log's transaction", async () => {
    const applyCalendar: ApplyCalendar = (_tx, calendar) =>
      Promise.resolve(
        calendar.includes("UID:parents-evening@example.org")
          ? [{ kind: "invite" as const, outcome: "created" as const, uid: "u", title: "t" }]
          : [],
      );
    await processMessage(db, fixture("with-invite.eml"), source, { applyCalendar });
    expect(await db.inboxMessage.findFirstOrThrow()).toMatchObject({
      status: "invite",
      actions: [{ kind: "invite", outcome: "created" }],
    });
  });

  it("EML-3: logs a calendar part that is no invite, such as a reply, as logged", async () => {
    const applyCalendar: ApplyCalendar = () =>
      Promise.resolve([{ kind: "calendar" as const, method: "REPLY" }]);
    await processMessage(db, fixture("with-invite.eml"), source, { applyCalendar });
    expect(await db.inboxMessage.findFirstOrThrow()).toMatchObject({
      status: "logged",
      actions: [{ kind: "calendar", method: "REPLY" }],
    });
  });

  // With AI on, what isn't an invite is read for what it holds; the job goes only once the import is saved.
  it("AI-2: with AI on, sends a member's message without an invite to AI import, queued", async () => {
    await db.aiProvider.create({
      data: { kind: "openai", endpoint: "http://ollama:11434/v1", model: "llama3.2" },
    });
    const queued: string[] = [];
    const queueImport = async ({ importId }: { importId: string }) => {
      // Saved and committed before the worker is told.
      expect(await db.aiImport.count({ where: { id: importId } })).toBe(1);
      queued.push(importId);
    };
    try {
      await processMessage(db, fixture("from-member.eml"), source, { queueImport });
      const row = await db.inboxMessage.findFirstOrThrow();
      const ai = await db.aiImport.findFirstOrThrow({ where: { inputType: "email" } });
      expect(row).toMatchObject({
        status: "queued",
        actions: [{ kind: "ai_import", importId: ai.id }],
      });
      expect(ai.input).toBe(
        "Subject: Swimming moved to Thursday\n\nSwimming is on Thursday at 5 from next week.",
      );
      expect(ai.startedByMemberId).toBeNull();
      expect(queued).toEqual([ai.id]);
    } finally {
      await db.aiProvider.deleteMany();
      await db.aiImport.deleteMany();
    }
  });

  // A folder rebuilt, or a copy delivered again, must not apply an invite twice.
  it("EML-2: acts on a Message-ID once", async () => {
    let applied = 0;
    const applyCalendar: ApplyCalendar = () => {
      applied += 1;
      return Promise.resolve([]);
    };
    expect(
      await processMessage(db, fixture("with-invite.eml"), source, { applyCalendar }),
    ).not.toBeNull();
    const again = { uidValidity: 8n, uid: 1n };
    expect(
      await processMessage(db, fixture("with-invite.eml"), again, { applyCalendar }),
    ).toBeNull();
    expect(applied).toBe(1);
    expect(await db.inboxMessage.count()).toBe(1);
  });

  it("EML-4: names a message without a Message-ID by its folder and UID", async () => {
    await processMessage(db, fixture("no-message-id.eml"), source);
    expect(await db.inboxMessage.findFirstOrThrow()).toMatchObject({
      messageId: "<7.12@inbox.lantern>",
      subject: "Term dates",
      status: "logged",
    });
    expect(await processMessage(db, fixture("no-message-id.eml"), source)).toBeNull();
  });

  it("EML-4: logs an invite that fails as failed, with nothing it wrote kept", async () => {
    const applyCalendar: ApplyCalendar = async (tx) => {
      await tx.calendar.create({ data: { name: "Half made", color: "slate" } });
      throw new Error("Broken invite");
    };
    await processMessage(db, fixture("with-invite.eml"), source, { applyCalendar });
    expect(await db.inboxMessage.findFirstOrThrow()).toMatchObject({
      messageId: "<invite-1@example.org>",
      status: "failed",
      actions: [{ kind: "error", message: "Lantern couldn't apply the message's invite." }],
    });
    expect(await db.calendar.count({ where: { name: "Half made" } })).toBe(0);
  });

  it("EML-4: logs a message over 25 MB as failed without parsing it", async () => {
    const huge = Buffer.alloc(MAX_MESSAGE_BYTES + 1, "a");
    await processMessage(db, huge, source);
    expect(await db.inboxMessage.findFirstOrThrow()).toMatchObject({
      messageId: "<7.12@inbox.lantern>",
      status: "failed",
    });
  });
});

describe("listInboxMessages", () => {
  it("EML-4: is for admins only", async () => {
    await expect(listInboxMessages(db, adult)).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("EML-4: pages the log newest first", async () => {
    for (let uid = 1; uid <= INBOX_PAGE_SIZE + 2; uid += 1) {
      await processMessage(db, fixture("no-message-id.eml"), { uidValidity: 7n, uid: BigInt(uid) });
    }
    const first = await listInboxMessages(db, admin);
    expect(first.messages).toHaveLength(INBOX_PAGE_SIZE);
    expect(first.messages[0]?.id).toBe(
      (await db.inboxMessage.findFirstOrThrow({ orderBy: { id: "desc" } })).id,
    );
    const second = await listInboxMessages(db, admin, first.next ?? undefined);
    expect(second.messages).toHaveLength(2);
    expect(second.next).toBeNull();
    expect(second.messages[0]).toMatchObject({
      from: "school@example.org",
      status: "logged",
      actions: [],
    });
  });
});
