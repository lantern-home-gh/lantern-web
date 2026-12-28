// session.int.test.ts: the watcher's IMAP session against the test stack's GreenMail: listing and downloading past a
// UID, waiting for new mail through IDLE, a dropped connection, and the failures that name their cause.

import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import {
  createTestFolder,
  deliverTestMessage,
  openDroppingLink,
  type DroppingLink,
} from "../../inbox/test-support";
import { UnavailableError } from "../../errors";
import { openMailbox, type MailSession } from "./session";

const fixture = (name: string) =>
  readFileSync(new URL(`../../inbox/fixtures/${name}`, import.meta.url));

let link: DroppingLink | null = null;
let session: MailSession | null = null;

/**
 * Opens a session on a new folder of the test mailbox, through a link the test can cut.
 *
 * @returns The folder's name and the session.
 */
async function openTestSession(): Promise<{ folder: string; session: MailSession }> {
  const folder = await createTestFolder();
  link = await openDroppingLink(folder);
  session = await openMailbox(link.settings);
  return { folder, session };
}

afterEach(async () => {
  await session?.close();
  await link?.close();
  session = null;
  link = null;
});

describe("openMailbox", () => {
  it("EML-1: lists the messages past a UID in order, with their sizes, and downloads each", async () => {
    const { folder, session: opened } = await openTestSession();
    await deliverTestMessage(folder, fixture("from-member.eml"));
    await deliverTestMessage(folder, fixture("from-stranger.eml"));
    await deliverTestMessage(folder, fixture("with-invite.eml"));
    const all = await opened.listAfter(0n);
    expect(all.map((message) => message.uid)).toEqual([1n, 2n, 3n]);
    expect(all[1]?.size).toBe(fixture("from-stranger.eml").length);
    // Past the newest message, `n:*` would still name it; the session leaves it out.
    expect(await opened.listAfter(3n)).toEqual([]);
    expect((await opened.listAfter(1n)).map((message) => message.uid)).toEqual([2n, 3n]);
    const source = await opened.download(2n);
    expect(source?.toString("utf8")).toContain("Message-ID: <stranger-1@shop.example>");
    expect(opened.uidNext()).toBe(4);
    expect(opened.uidValidity()).toBeGreaterThan(0n);
  });

  it("EML-1: finds nothing in an empty folder", async () => {
    const { session: opened } = await openTestSession();
    expect(await opened.listAfter(0n)).toEqual([]);
  });

  // The watcher's main path: idling until the server says mail arrived, then the check's NOOP ending the IDLE.
  it("EML-1: ends a wait when a message arrives while it idles, and lists it after", async () => {
    const { folder, session: opened } = await openTestSession();
    expect(opened.idle).toBe(true);
    const started = performance.now();
    const waited = opened.wait(30_000, new AbortController().signal);
    // Delivered from another connection once the IDLE has had a moment to start.
    await new Promise((resolve) => {
      setTimeout(resolve, 200);
    });
    await deliverTestMessage(folder, fixture("from-member.eml"));
    await waited;
    expect(performance.now() - started).toBeLessThan(10_000);
    expect((await opened.listAfter(0n)).map((message) => message.uid)).toEqual([1n]);
  });

  it("EML-1: ends a wait when its time is up or its signal aborts", async () => {
    const { session: opened } = await openTestSession();
    await opened.wait(100, new AbortController().signal);
    const controller = new AbortController();
    const waited = opened.wait(30_000, controller.signal);
    controller.abort();
    await waited;
    // The session still works after the IDLEs.
    expect(await opened.listAfter(0n)).toEqual([]);
  });

  it("EML-1: rejects a wait, and every read after, when the connection drops", async () => {
    const { session: opened } = await openTestSession();
    const waited = opened.wait(30_000, new AbortController().signal);
    link?.drop();
    await expect(waited).rejects.toMatchObject({ code: "inbox_unreachable" });
    await expect(opened.listAfter(0n)).rejects.toBeInstanceOf(UnavailableError);
    await expect(opened.wait(100, new AbortController().signal)).rejects.toMatchObject({
      code: "inbox_unreachable",
    });
  });

  it("EML-1: refuses a wrong password as inbox_unauthorized", async () => {
    const folder = await createTestFolder();
    link = await openDroppingLink(folder);
    await expect(
      openMailbox({ ...link.settings, password: "not-the-password" }),
    ).rejects.toMatchObject({ code: "inbox_unauthorized" });
  });

  it("EML-1: refuses a folder that isn't there as inbox_no_folder", async () => {
    link = await openDroppingLink("Not-There");
    await expect(openMailbox(link.settings)).rejects.toMatchObject({ code: "inbox_no_folder" });
  });
});
