// keys.int.test.ts: the household's VAPID pair against a real database, when its private half was sealed under another
// APP_SECRET_KEY, as after a move from hosting or a restore with another .env (#1938, #1942).

// Nothing replaces the pair by itself: a push is held and its subscription kept, so putting the old key back brings
// everything back. Only the admin's reset replaces it, once, marking every subscription (kept for its prefs, pushed to
// no more) and auditing; a pair that reads, and a malformed value, are never replaced; two resets at once make one.

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getDb } from "../db";
import { KeysUnreadableError } from "../errors";
import { ensurePushKeys, pushKeyPair, pushKeysState, replaceUnreadablePushKeys } from "./keys";
import { sendPush, type PushMessage } from "./send";

const db = getDb();
const BEFORE = "0123456789abcdef0123456789abcdef";
const AFTER = "fedcba9876543210fedcba9876543210";
// RFC 8291 Appendix A's browser keys, so a push to these subscriptions can really be encrypted.
const BROWSER = {
  p256dh: "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4",
  auth: "BTBZMqHH6r4Tts7J_aSIgg",
};
const MESSAGE: PushMessage = {
  payload: { title: "Bins", body: "Take the bins out.", path: "/app/chores" },
  ttlSeconds: 60,
  urgency: "normal",
};

beforeAll(async () => {
  await db.user.create({ data: { id: "user-jo", name: "Jo", email: "jo@example.com" } });
});

afterAll(async () => {
  await db.$disconnect();
});

/**
 * Starts over as a household whose pair was made under `secret`, with two browsers subscribed to it.
 *
 * @param secret - The APP_SECRET_KEY the pair is sealed under.
 * @returns The pair's public half.
 */
async function householdUnder(secret: string): Promise<string> {
  await db.pushSubscription.deleteMany({});
  await db.pushKey.deleteMany({});
  await ensurePushKeys(db, { secret });
  await db.pushSubscription.createMany({
    data: ["a", "b"].map((name) => ({
      userId: "user-jo",
      endpoint: `https://push.example.com/${name}`,
      keys: BROWSER,
    })),
  });
  return (await db.pushKey.findFirstOrThrow({ where: { singleton: true } })).publicKey;
}

/**
 * Counts the replacements so far.
 *
 * @returns How many the audit log holds.
 */
async function rotations(): Promise<number> {
  return db.auditLog.count({ where: { action: "push.rotate_key" } });
}

describe("a pair sealed under another key", () => {
  it("is refused, not replaced, by the readers", async () => {
    const publicKey = await householdUnder(BEFORE);
    const before = await rotations();

    await expect(pushKeyPair(db, { secret: AFTER })).rejects.toBeInstanceOf(KeysUnreadableError);
    expect(await pushKeysState(db, { secret: AFTER })).toBe("unreadable");
    expect((await db.pushKey.findFirstOrThrow()).publicKey).toBe(publicKey);
    expect(await db.pushSubscription.count()).toBe(2);
    expect(await rotations()).toBe(before);
  });

  // #1942: the worker's first due push used to replace the pair before anyone could put the old key back.
  it("holds a push, keeps the subscription, and comes back with the old key", async () => {
    const publicKey = await householdUnder(BEFORE);
    const subscription = await db.pushSubscription.findFirstOrThrow();
    let sent = 0;
    const fetch = (() => {
      sent += 1;
      return Promise.resolve(new Response(null, { status: 201 }));
    }) as typeof globalThis.fetch;
    const deps = { fetch, subject: "https://lantern.example.org" };

    expect(await sendPush(db, subscription.id, MESSAGE, { ...deps, secret: AFTER })).toBe("held");
    expect(sent).toBe(0);
    expect(await db.pushSubscription.count()).toBe(2);

    // The old key put back: the same pair signs again, and the same subscription is pushed to.
    expect((await pushKeyPair(db, { secret: BEFORE })).publicKey).toBe(publicKey);
    expect(await sendPush(db, subscription.id, MESSAGE, { ...deps, secret: BEFORE })).toBe("sent");
    expect(sent).toBe(1);
  });

  it("is replaced once by the admin's reset, marking every subscription, which gets nothing more", async () => {
    const old = await householdUnder(BEFORE);
    const before = await rotations();
    const subscription = await db.pushSubscription.findFirstOrThrow();

    expect(await replaceUnreadablePushKeys(db, "system", { secret: AFTER })).toBe(true);

    const fresh = await pushKeyPair(db, { secret: AFTER });
    expect(fresh.publicKey).not.toBe(old);
    // Kept, with their prefs, for each browser's new subscription to take (#1942), but never pushed to.
    expect(await db.pushSubscription.count({ where: { keyReplacedAt: { not: null } } })).toBe(2);
    let sent = 0;
    const fetch = (() => {
      sent += 1;
      return Promise.resolve(new Response(null, { status: 201 }));
    }) as typeof globalThis.fetch;
    expect(
      await sendPush(db, subscription.id, MESSAGE, {
        fetch,
        secret: AFTER,
        subject: "https://lantern.example.org",
      }),
    ).toBe("gone");
    expect(sent).toBe(0);
    const audit = await db.auditLog.findFirstOrThrow({
      where: { action: "push.rotate_key" },
      orderBy: { createdAt: "desc" },
    });
    expect(audit).toMatchObject({ actor: "system", diff: { subscriptionsReplaced: 2 } });
    // A reset repeated finds a pair that reads, and changes nothing.
    expect(await replaceUnreadablePushKeys(db, "system", { secret: AFTER })).toBe(false);
    expect(await rotations()).toBe(before + 1);
  });

  it("makes one pair when two resets come at once", async () => {
    await householdUnder(BEFORE);
    const before = await rotations();

    const both = await Promise.all([
      replaceUnreadablePushKeys(db, "system", { secret: AFTER }),
      replaceUnreadablePushKeys(db, "system", { secret: AFTER }),
    ]);

    expect(both.filter(Boolean)).toHaveLength(1);
    expect(await rotations()).toBe(before + 1);
  });
});

describe("a pair that reads, or a value that's malformed", () => {
  it("leaves a pair that reads, and its subscriptions, alone", async () => {
    const publicKey = await householdUnder(BEFORE);
    const before = await rotations();

    expect((await pushKeyPair(db, { secret: BEFORE })).publicKey).toBe(publicKey);
    expect(await replaceUnreadablePushKeys(db, "system", { secret: BEFORE })).toBe(false);
    expect(await db.pushSubscription.count()).toBe(2);
    expect(await rotations()).toBe(before);
  });

  it("never replaces a malformed value, which isn't a key mismatch", async () => {
    await householdUnder(BEFORE);
    const sealed = (await db.pushKey.findFirstOrThrow({ where: { singleton: true } }))
      .privateKeyEncrypted;
    // Not a sealed value at all, and a sealed one whose tag was cut short (#1942): neither is a key mismatch.
    for (const broken of ["not sealed", sealed.slice(0, -2)]) {
      await db.pushKey.update({
        where: { singleton: true },
        data: { privateKeyEncrypted: broken },
      });

      await expect(pushKeyPair(db, { secret: AFTER })).rejects.toThrow(/malformed/);
      await expect(replaceUnreadablePushKeys(db, "system", { secret: AFTER })).rejects.toThrow(
        /malformed/,
      );
    }
    expect(await db.pushSubscription.count()).toBe(2);
  });
});
