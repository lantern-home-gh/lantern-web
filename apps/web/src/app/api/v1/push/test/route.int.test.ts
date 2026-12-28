// route.int.test.ts: POST /api/v1/push/test: a test notification queued to the caller's own browser, worded in the
// household's locale, whatever kinds it has on; never to someone else's, a display's, or past five in ten minutes.

process.env.APP_BASE_URL = "http://localhost:3000";
process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";

import { SEND_PUSH_QUEUE, deriveKey, encryptSecret, getDb, type SendPushJob } from "@app/core";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { call, seedCalendar, type EventSeed } from "../../events/test-support";
import { PUT as save } from "../subscriptions/route";
import { POST } from "./route";

const queued: { queue: string; data: object }[] = [];

vi.mock("@/server/principal", () => import("../../events/test-support"));
vi.mock("@/server/jobs", () => ({
  enqueue: (queue: string, data: object) => {
    queued.push({ queue, data });
    return Promise.resolve("job-1");
  },
}));

let seed: EventSeed;
const db = getDb();

const KEYS = {
  p256dh: "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4",
  auth: "BTBZMqHH6r4Tts7J_aSIgg",
};
const MINE = "https://fcm.googleapis.com/fcm/send/jo-phone";
const SAMS = "https://fcm.googleapis.com/fcm/send/sam-phone";

beforeAll(async () => {
  seed = await seedCalendar();
  // Every kind off: a test goes regardless.
  await call(save, "PUT", "/api/v1/push/subscriptions", {
    principal: seed.admin,
    body: { endpoint: MINE, keys: KEYS },
  });
  await call(save, "PUT", "/api/v1/push/subscriptions", {
    principal: seed.adult,
    body: { endpoint: SAMS, keys: KEYS },
  });
});

beforeEach(() => {
  queued.length = 0;
});

afterAll(async () => {
  await seed.listener.stop();
  await db.$disconnect();
});

const test = (endpoint: string, principal = seed.admin) =>
  call(POST, "POST", "/api/v1/push/test", { principal, body: { endpoint } });

describe("POST /api/v1/push/test", () => {
  it("queues one push to the caller's own browser, whatever kinds it has on", async () => {
    expect((await test(MINE)).status).toBe(204);
    const mine = await db.pushSubscription.findUniqueOrThrow({ where: { endpoint: MINE } });
    expect(queued).toEqual([
      {
        queue: SEND_PUSH_QUEUE,
        data: {
          subscriptionId: mine.id,
          message: {
            payload: {
              title: "Lantern",
              body: "Notifications work on this device.",
              path: "/app/more/notifications",
              tag: "test",
            },
            ttlSeconds: 600,
            urgency: "high",
          },
        } satisfies SendPushJob,
      },
    ]);
  });

  it("refuses someone else's browser, a display, and a contributor", async () => {
    expect((await test(SAMS)).status).toBe(404);
    expect((await test(MINE, seed.display)).status).toBe(403);
    expect((await test(MINE, seed.contributor)).status).toBe(403);
    expect(
      (await call(POST, "POST", "/api/v1/push/test", { body: { endpoint: MINE } })).status,
    ).toBe(401);
    expect(queued).toEqual([]);
  });

  // A few tries while setting a phone up are fine; a stuck button or a script isn't.
  it("stops after five in ten minutes", async () => {
    const statuses = [];
    for (let attempt = 0; attempt < 5; attempt += 1) {
      statuses.push((await test(SAMS, seed.adult)).status);
    }
    expect(statuses).toEqual([204, 204, 204, 204, 204]);
    const sixth = await test(SAMS, seed.adult);
    expect(sixth.status).toBe(422);
    expect(await sixth.json()).toMatchObject({ code: "rate_limited" });
    expect(queued).toHaveLength(5);
  });

  // #1947: a test that can't go out said Sent, and a member checking might turn notifications off and lose the device.
  it("refuses while the household's key pair can't be read, queuing nothing", async () => {
    await db.pushKey.deleteMany({});
    await db.pushKey.create({
      data: {
        publicKey: "BOldPublicKey",
        privateKeyEncrypted: encryptSecret(deriveKey("another key", "vapid-private-key"), "old"),
      },
    });

    const refused = await test(MINE);

    expect(refused.status).toBe(409);
    expect(await refused.json()).toMatchObject({ code: "keys_unreadable" });
    expect(queued).toHaveLength(0);
    await db.pushKey.deleteMany({});
  });

  it("treats a subscription made with a replaced key pair as not saved", async () => {
    await db.pushSubscription.update({
      where: { endpoint: MINE },
      data: { keyReplacedAt: new Date() },
    });

    expect((await test(MINE)).status).toBe(404);
    expect(queued).toHaveLength(0);
  });
});
