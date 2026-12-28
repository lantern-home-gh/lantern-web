// route.int.test.ts: /api/v1/push/key and /api/v1/push/subscriptions: a signed-in member's browser gets the
// household's public key and saves, reads, and removes its subscription; displays and contributors can't.

// The key pair is made once, even by several first uses at once, with its private half encrypted. A browser's
// subscription saved by someone else who signs in there becomes theirs with every kind off, and saving again keeps
// the prefs unless new ones are sent.

process.env.APP_BASE_URL = "http://localhost:3000";
process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";

import { ensurePushKeys, getDb, pushKeyPair, type Principal } from "@app/core";
import { DEFAULT_PUSH_PREFS, pushKeySchema, pushSubscriptionSchema } from "@app/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { call, seedCalendar, type EventSeed } from "../../events/test-support";
import { GET as getKey } from "../key/route";
import { DELETE, GET, PUT } from "./route";

vi.mock("@/server/principal", () => import("../../events/test-support"));

let seed: EventSeed;
const db = getDb();

// RFC 8291 Appendix A's browser keys: a real P-256 point and a 16-octet secret.
const KEYS = {
  p256dh: "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4",
  auth: "BTBZMqHH6r4Tts7J_aSIgg",
};
const ENDPOINT = "https://fcm.googleapis.com/fcm/send/browser-one";

beforeAll(async () => {
  seed = await seedCalendar();
  // The seed's child has a login's id but no login row; a subscription needs one.
  await db.user.create({ data: { id: "user-kit", name: "Kit", email: "kit@example.com" } });
});

afterAll(async () => {
  await seed.listener.stop();
  await db.$disconnect();
});

const save = (body: unknown, principal: Principal = seed.admin) =>
  call(PUT, "PUT", "/api/v1/push/subscriptions", { principal, body });
const read = (principal: Principal, endpoint = ENDPOINT) =>
  call(GET, "GET", `/api/v1/push/subscriptions?endpoint=${encodeURIComponent(endpoint)}`, {
    principal,
  });
const remove = (principal: Principal, endpoint = ENDPOINT) =>
  call(DELETE, "DELETE", `/api/v1/push/subscriptions?endpoint=${encodeURIComponent(endpoint)}`, {
    principal,
  });

describe("the household's key pair", () => {
  // Two first uses at once (the worker starting while a browser subscribes) must leave one pair, or the browsers
  // subscribed with the losing key would never be reached.
  it("is made once, by several first uses at once, and read the same by every member", async () => {
    const made = await Promise.all(Array.from({ length: 5 }, () => ensurePushKeys(db)));
    expect(made.filter(Boolean)).toHaveLength(1);
    expect(await db.pushKey.count()).toBe(1);

    const responses = await Promise.all(
      [seed.admin, seed.adult, seed.child].map((principal) =>
        call(getKey, "GET", "/api/v1/push/key", { principal }),
      ),
    );
    const keys = await Promise.all(
      responses.map(async (response) => pushKeySchema.parse(await response.json()).publicKey),
    );
    expect(new Set(keys).size).toBe(1);
    expect(keys[0]).toHaveLength(87);
  });

  it("keeps the private half encrypted, and decrypts it for signing", async () => {
    const row = await db.pushKey.findUniqueOrThrow({ where: { singleton: true } });
    const pair = await pushKeyPair(db);
    expect(pair.publicKey).toBe(row.publicKey);
    expect(pair.privateKey).toHaveLength(43);
    expect(row.privateKeyEncrypted).not.toContain(pair.privateKey);
  });

  it("is for signed-in members only", async () => {
    expect((await call(getKey, "GET", "/api/v1/push/key")).status).toBe(401);
    for (const principal of [seed.display, seed.contributor]) {
      expect((await call(getKey, "GET", "/api/v1/push/key", { principal })).status).toBe(403);
    }
  });
});

describe("a browser's subscription", () => {
  it("is saved with every kind off, read back without its keys, and keeps its prefs on a save without them", async () => {
    const saved = await save({ endpoint: ENDPOINT, keys: KEYS });
    expect(saved.status).toBe(200);
    expect(pushSubscriptionSchema.parse(await saved.json())).toEqual({
      endpoint: ENDPOINT,
      prefs: DEFAULT_PUSH_PREFS,
    });

    const prefs = { ...DEFAULT_PUSH_PREFS, rewardRequests: true, eventLeadMinutes: 30 };
    expect((await save({ endpoint: ENDPOINT, keys: KEYS, prefs })).status).toBe(200);
    // The browser re-saving its subscription, as it does on each visit, sends no prefs.
    await save({ endpoint: ENDPOINT, keys: KEYS });
    const body = (await (await read(seed.admin)).json()) as unknown;
    expect(body).toEqual({ endpoint: ENDPOINT, prefs });
    expect(JSON.stringify(body)).not.toContain(KEYS.auth);
  });

  it("becomes the next user's, with every kind off, when someone else signs in to that browser", async () => {
    await save({
      endpoint: ENDPOINT,
      keys: KEYS,
      prefs: { ...DEFAULT_PUSH_PREFS, choreReminders: true },
    });
    const taken = await save({ endpoint: ENDPOINT, keys: KEYS }, seed.child);
    expect(pushSubscriptionSchema.parse(await taken.json()).prefs).toEqual(DEFAULT_PUSH_PREFS);
    expect((await read(seed.admin)).status).toBe(404);
    expect((await read(seed.child)).status).toBe(200);
    expect(await db.pushSubscription.count({ where: { endpoint: ENDPOINT } })).toBe(1);
  });

  it("is removed only by its own user, and removing it again answers 204", async () => {
    expect((await remove(seed.admin)).status).toBe(204);
    expect((await read(seed.child)).status).toBe(200);
    expect((await remove(seed.child)).status).toBe(204);
    expect((await read(seed.child)).status).toBe(404);
    expect((await remove(seed.child)).status).toBe(204);
  });

  it("refuses an address that isn't https, and keys that aren't a browser's", async () => {
    expect((await save({ endpoint: "http://push.example.org/x", keys: KEYS })).status).toBe(400);
    expect((await save({ endpoint: ENDPOINT, keys: { ...KEYS, auth: "short" } })).status).toBe(400);
    const notAPoint = await save({ endpoint: ENDPOINT, keys: { ...KEYS, p256dh: "A".repeat(87) } });
    expect(notAPoint.status).toBe(422);
    expect(await notAPoint.json()).toMatchObject({ code: "invalid_push_keys" });
  });

  it("is for signed-in members only", async () => {
    expect((await call(PUT, "PUT", "/api/v1/push/subscriptions", { body: {} })).status).toBe(401);
    for (const principal of [seed.display, seed.contributor]) {
      expect((await save({ endpoint: ENDPOINT, keys: KEYS }, principal)).status).toBe(403);
      expect((await read(principal)).status).toBe(403);
      expect((await remove(principal)).status).toBe(403);
    }
  });
});

describe("a browser subscribing again after an admin's reset (#1942)", () => {
  const OLD = "https://fcm.googleapis.com/fcm/send/before-the-reset";
  const NEW = "https://fcm.googleapis.com/fcm/send/after-the-reset";
  const CHOSEN = { ...DEFAULT_PUSH_PREFS, eventReminders: true, choreReminders: true };

  // The reset marks the subscriptions made with the old pair; the browser's new one names the old to take its kinds,
  // rather than starting with every kind off while the page says notifications are on.
  it("takes the replaced subscription's prefs, and the old row goes", async () => {
    expect((await save({ endpoint: OLD, keys: KEYS, prefs: CHOSEN })).status).toBe(200);
    await db.pushSubscription.update({
      where: { endpoint: OLD },
      data: { keyReplacedAt: new Date() },
    });

    const saved = await save({ endpoint: NEW, keys: KEYS, replaces: OLD });

    expect(saved.status).toBe(200);
    expect(pushSubscriptionSchema.parse(await saved.json()).prefs).toEqual(CHOSEN);
    expect(await db.pushSubscription.findUnique({ where: { endpoint: OLD } })).toBeNull();
    expect(await db.pushSubscription.findUniqueOrThrow({ where: { endpoint: NEW } })).toMatchObject(
      { keyReplacedAt: null },
    );
  });

  it("never takes someone else's prefs, or removes their subscription", async () => {
    expect((await save({ endpoint: OLD, keys: KEYS, prefs: CHOSEN }, seed.admin)).status).toBe(200);

    const saved = await save({ endpoint: `${NEW}-adult`, keys: KEYS, replaces: OLD }, seed.adult);

    expect(pushSubscriptionSchema.parse(await saved.json()).prefs).toEqual(DEFAULT_PUSH_PREFS);
    expect(await db.pushSubscription.findUnique({ where: { endpoint: OLD } })).not.toBeNull();
  });

  // #1950: a tab left open across the reset can clear the mark with a plain save before the browser's new subscription
  // names the row; the choices still come across.
  it("takes the choices from a row whose mark was cleared, and the row goes", async () => {
    const cleared = `${OLD}-cleared`;
    expect((await save({ endpoint: cleared, keys: KEYS, prefs: CHOSEN })).status).toBe(200);

    const saved = await save({ endpoint: `${NEW}-after-tab`, keys: KEYS, replaces: cleared });

    expect(pushSubscriptionSchema.parse(await saved.json()).prefs).toEqual(CHOSEN);
    expect(await db.pushSubscription.findUnique({ where: { endpoint: cleared } })).toBeNull();
  });

  it("clears the mark when the same browser saves the same subscription again", async () => {
    await db.pushSubscription.update({
      where: { endpoint: OLD },
      data: { keyReplacedAt: new Date() },
    });

    expect((await save({ endpoint: OLD, keys: KEYS })).status).toBe(200);

    expect(await db.pushSubscription.findUniqueOrThrow({ where: { endpoint: OLD } })).toMatchObject(
      { keyReplacedAt: null, prefs: CHOSEN },
    );
  });
});
