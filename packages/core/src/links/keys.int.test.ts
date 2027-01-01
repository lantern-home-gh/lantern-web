// keys.int.test.ts: the household's link signing key against a real database, when its private half was sealed under
// another APP_SECRET_KEY, as after a move from hosting or a restore with another .env (#1938, #1942).

// Nothing replaces the pair by itself: the readers refuse, and the share senders send nothing and record no failure,
// so putting the old key back brings every link back, and sends what waited. Only the admin's reset replaces it, once,
// marking every link to be linked again; a link made afterwards isn't marked; a pair that reads, and a malformed value,
// are never replaced.

import { afterAll, describe, expect, it } from "vitest";
import { getDb } from "../db";
import { KeysUnreadableError } from "../errors";
import type { Principal } from "../principal";
import { sendDueAlbumShares, unshareAlbum } from "./albums";
import { sendDueShares, unshareCalendar } from "./calendars";
import { linkKeyState, linkPrivateKey, linkPublicKey, replaceUnreadableLinkKey } from "./keys";

const db = getDb();
const BEFORE = "0123456789abcdef0123456789abcdef";
const AFTER = "fedcba9876543210fedcba9876543210";
const ADMIN: Principal = {
  kind: "user",
  userId: "admin",
  memberId: "0190f3a0-0000-7000-8000-0000000000ad",
  role: "admin",
};

afterAll(async () => {
  await db.$disconnect();
});

/**
 * Starts over as a household whose pair was made under `secret`, linked with two others, sharing a calendar with the
 * first, due now.
 *
 * @param secret - The APP_SECRET_KEY the pair is sealed under.
 * @returns The pair's public half.
 */
async function householdUnder(secret: string): Promise<string> {
  await db.link.deleteMany({});
  await db.linkKey.deleteMany({});
  await db.calendar.deleteMany({ where: { name: "Family" } });
  const publicKey = await linkPublicKey(db, { secret });
  await db.link.createMany({
    data: ["Garcia", "Okafor"].map((peerName, index) => ({
      peerLinkId: `0190f3a0-0000-7000-8000-00000000000${String(index)}`,
      peerName,
      peerAddress: `https://${peerName.toLowerCase()}.example.com`,
      peerPublicKey: "A".repeat(43),
    })),
  });
  const calendar = await db.calendar.create({ data: { name: "Family", color: "coral" } });
  const garcia = await db.link.findFirstOrThrow({ where: { peerName: "Garcia" } });
  await db.linkShare.create({ data: { linkId: garcia.id, calendarId: calendar.id } });
  return publicKey;
}

/**
 * Counts the replacements so far.
 *
 * @returns How many the audit log holds.
 */
async function rotations(): Promise<number> {
  return db.auditLog.count({ where: { action: "link.rotate_key" } });
}

/**
 * Counts the links marked to be linked again.
 *
 * @returns How many.
 */
async function waiting(): Promise<number> {
  return db.link.count({ where: { relinkNeededAt: { not: null } } });
}

describe("a pair sealed under another key", () => {
  it("is refused, not replaced, by the readers", async () => {
    const publicKey = await householdUnder(BEFORE);
    const before = await rotations();

    await expect(linkPublicKey(db, { secret: AFTER })).rejects.toBeInstanceOf(KeysUnreadableError);
    await expect(linkPrivateKey(db, { secret: AFTER })).rejects.toBeInstanceOf(KeysUnreadableError);
    expect(await linkKeyState(db, { secret: AFTER })).toBe("unreadable");
    expect((await db.linkKey.findFirstOrThrow()).publicKey).toBe(publicKey);
    expect(await waiting()).toBe(0);
    expect(await rotations()).toBe(before);
  });

  // #1942: the worker's first run used to replace the pair, then push every due share signed with the new key.
  it("sends nothing from the share job and records no failure, and comes back with the old key", async () => {
    const publicKey = await householdUnder(BEFORE);
    let sent = 0;
    const fetch = (() => {
      sent += 1;
      return Promise.resolve(new Response(null, { status: 200 }));
    }) as typeof globalThis.fetch;

    expect(await sendDueShares(db, { secret: AFTER, fetch })).toEqual({
      sent: 0,
      failed: 0,
      unreadable: true,
    });
    expect(sent).toBe(0);
    expect(await db.linkShare.findFirstOrThrow()).toMatchObject({ failures: 0, errorCode: null });

    // The old key put back: the same pair, no link marked, and the share goes out.
    expect(await linkPublicKey(db, { secret: BEFORE })).toBe(publicKey);
    expect(await waiting()).toBe(0);
    expect((await sendDueShares(db, { secret: BEFORE, fetch })).sent).toBe(1);
    expect(sent).toBe(1);
  });

  it("is replaced once by the admin's reset, marking every link, and a run after skips them", async () => {
    const old = await householdUnder(BEFORE);
    const before = await rotations();
    let sent = 0;
    const fetch = (() => {
      sent += 1;
      return Promise.resolve(new Response(null, { status: 200 }));
    }) as typeof globalThis.fetch;

    expect(await replaceUnreadableLinkKey(db, "system", { secret: AFTER })).toBe(true);

    expect(await linkPublicKey(db, { secret: AFTER })).not.toBe(old);
    expect(await waiting()).toBe(2);
    const audit = await db.auditLog.findFirstOrThrow({
      where: { action: "link.rotate_key" },
      orderBy: { createdAt: "desc" },
    });
    expect(audit).toMatchObject({ actor: "system", diff: { linksToRelink: 2 } });
    // The marked link's share is never signed with the new key, which the other household would refuse.
    expect(await sendDueShares(db, { secret: AFTER, fetch })).toEqual({ sent: 0, failed: 0 });
    expect(sent).toBe(0);
    expect(await replaceUnreadableLinkKey(db, "system", { secret: AFTER })).toBe(false);
    expect(await rotations()).toBe(before + 1);
  });

  // #2193: a share stopped while the other household was down waits to be told.
  it("keeps a removal still to be sent, sends it with the old key, and never with a new one", async () => {
    for (const reset of [false, true]) {
      await householdUnder(BEFORE);
      const { linkId, calendarId } = await db.linkShare.findFirstOrThrow();
      const album = await db.album.create({
        data: { name: "Summer", linkShares: { create: { linkId } } },
      });
      await unshareCalendar(db, ADMIN, linkId, calendarId, { secret: BEFORE });
      await unshareAlbum(db, ADMIN, linkId, album.id, { secret: BEFORE });
      const paths: string[] = [];
      const fetch = ((input: string) => {
        paths.push(new URL(input).pathname);
        return Promise.resolve(new Response(null, { status: 204 }));
      }) as typeof globalThis.fetch;
      const run = async (secret: string) => {
        await sendDueShares(db, { secret, fetch });
        await sendDueAlbumShares(db, { secret, fetch });
      };
      const left = async () => (await db.linkShare.count()) + (await db.linkAlbumShare.count());

      await run(AFTER);
      if (reset) {
        await replaceUnreadableLinkKey(db, "system", { secret: AFTER });
        await run(AFTER);
      }
      expect(paths).toEqual([]);
      expect(await left()).toBe(2);

      if (reset) {
        // The household is asked to unlink then, and they go with the link.
        await db.link.delete({ where: { id: linkId } });
      } else {
        await run(BEFORE);
        expect(paths).toEqual(["/api/v1/links/calendars/remove", "/api/v1/links/albums/remove"]);
      }
      expect(await left()).toBe(0);
      await db.album.delete({ where: { id: album.id } });
    }
  });

  it("doesn't mark a link made after the reset", async () => {
    await householdUnder(BEFORE);
    await replaceUnreadableLinkKey(db, "system", { secret: AFTER });
    const made = await db.link.create({
      data: {
        peerLinkId: "0190f3a0-0000-7000-8000-0000000000ff",
        peerName: "Nguyen",
        peerAddress: "https://nguyen.example.com",
        peerPublicKey: "B".repeat(43),
      },
    });

    await linkPrivateKey(db, { secret: AFTER });

    expect((await db.link.findUniqueOrThrow({ where: { id: made.id } })).relinkNeededAt).toBeNull();
  });

  it("makes one pair when two resets come at once", async () => {
    await householdUnder(BEFORE);
    const before = await rotations();

    const both = await Promise.all([
      replaceUnreadableLinkKey(db, "system", { secret: AFTER }),
      replaceUnreadableLinkKey(db, "system", { secret: AFTER }),
    ]);

    expect(both.filter(Boolean)).toHaveLength(1);
    expect(await rotations()).toBe(before + 1);
  });
});

describe("a pair that reads, or a value that's malformed", () => {
  it("leaves a pair that reads, and its links, alone", async () => {
    const publicKey = await householdUnder(BEFORE);
    const before = await rotations();

    await linkPrivateKey(db, { secret: BEFORE });

    expect(await linkPublicKey(db, { secret: BEFORE })).toBe(publicKey);
    expect(await replaceUnreadableLinkKey(db, "system", { secret: BEFORE })).toBe(false);
    expect(await waiting()).toBe(0);
    expect(await rotations()).toBe(before);
  });

  it("never replaces a malformed value, which isn't a key mismatch", async () => {
    const publicKey = await householdUnder(BEFORE);
    const sealed = (await db.linkKey.findFirstOrThrow({ where: { singleton: true } }))
      .privateKeyEncrypted;
    // Not a sealed value at all, and a sealed one whose tag was cut short (#1942): neither is a key mismatch.
    for (const broken of ["not sealed", sealed.slice(0, -2)]) {
      await db.linkKey.update({
        where: { singleton: true },
        data: { privateKeyEncrypted: broken },
      });

      await expect(linkPrivateKey(db, { secret: AFTER })).rejects.toThrow(/malformed/);
      await expect(replaceUnreadableLinkKey(db, "system", { secret: AFTER })).rejects.toThrow(
        /malformed/,
      );
    }
    expect((await db.linkKey.findFirstOrThrow({ where: { singleton: true } })).publicKey).toBe(
      publicKey,
    );
    expect(await waiting()).toBe(0);
  });
});
