// send.int.test.ts: sending a push against a local push server and a real database: what arrives decrypts to the
// payload with the browser's key and carries a VAPID signature the household's key verifies.

// A 404 or 410 removes the subscription, a 429 or 503 is left for pg-boss to retry, other refusals are dropped, and a
// subscription pointing into a private network is never sent to. Only browsers that want a kind get it queued.

import http from "node:http";
import { webcrypto } from "node:crypto";
import type { AddressInfo } from "node:net";
import { DEFAULT_PUSH_PREFS, type PushPrefs } from "@app/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { getDb } from "../db";
import type { sendJob } from "../jobs/queue";
import { createGuardedFetch } from "../net/guarded-fetch";
import { fromBase64Url, toBase64Url } from "./encrypt";
import { pushKeyPair } from "./keys";
import { SEND_PUSH_QUEUE, notifyUsers, type SendPushJob } from "./notify";
import { PushRetryError, sendPush, type PushMessage } from "./send";

const db = getDb();
const { subtle } = webcrypto;
const SECRET = "0123456789abcdef0123456789abcdef";

// RFC 8291 Appendix A's browser: its private key lets the test read what the push service received.
const BROWSER = {
  p256dh: "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4",
  private: "q1dXpw3UpT5VOmu_cf_v6ih07Aems3njxI-JWgLcM94",
  auth: "BTBZMqHH6r4Tts7J_aSIgg",
};

const MESSAGE: PushMessage = {
  payload: {
    title: "A reward request is waiting",
    body: "Open Rewards to answer it.",
    path: "/app/rewards",
  },
  ttlSeconds: 3600,
  urgency: "normal",
};

/** What the push server saw. */
interface Received {
  path: string;
  headers: http.IncomingHttpHeaders;
  body: Buffer;
}

const received: Received[] = [];
let server: http.Server;
let origin = "";
const deps = {
  secret: SECRET,
  subject: "https://lantern.example.org",
  fetch: createGuardedFetch({ allowHosts: ["127.0.0.1"] }),
};

beforeAll(async () => {
  // Each path answers its own status, as push services do: /201/…, /410/…, /503/….
  server = http.createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    request.on("end", () => {
      received.push({
        path: request.url ?? "",
        headers: request.headers,
        body: Buffer.concat(chunks),
      });
      response.writeHead(Number((request.url ?? "/201").split("/")[1])).end();
    });
  });
  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });
  origin = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;
  await db.user.createMany({
    data: ["user-jo", "user-sam"].map((id) => ({ id, name: id, email: `${id}@example.com` })),
  });
});

afterAll(async () => {
  await new Promise((resolve) => {
    server.close(resolve);
  });
  await db.$disconnect();
});

/**
 * Saves a subscription straight into the table, as the route would for a browser of this push server's.
 *
 * @param path - The endpoint's path, starting with the status the server will answer.
 * @param options - Whose it is, its prefs, and its endpoint's origin.
 * @param options.userId - The login.
 * @param options.prefs - The kinds it wants.
 * @param options.at - The origin, the local push server's by default.
 * @returns The subscription's id.
 */
async function subscribe(
  path: string,
  options: { userId?: string; prefs?: Partial<PushPrefs>; at?: string } = {},
): Promise<string> {
  const row = await db.pushSubscription.create({
    data: {
      userId: options.userId ?? "user-jo",
      endpoint: `${options.at ?? origin}${path}`,
      keys: { p256dh: BROWSER.p256dh, auth: BROWSER.auth },
      prefs: { ...DEFAULT_PUSH_PREFS, ...options.prefs },
    },
  });
  return row.id;
}

/**
 * Decrypts a push body as the browser would (RFC 8291 Section 3, from the receiving side).
 *
 * @param body - What the push server received.
 * @returns The payload's text.
 */
async function decrypt(body: Buffer): Promise<string> {
  const salt = body.subarray(0, 16);
  const asPublic = body.subarray(21, 86);
  const point = fromBase64Url(BROWSER.p256dh);
  const algorithm = { name: "ECDH", namedCurve: "P-256" };
  const browserKey = await subtle.importKey(
    "jwk",
    {
      kty: "EC",
      crv: "P-256",
      x: toBase64Url(point.slice(1, 33)),
      y: toBase64Url(point.slice(33)),
      d: BROWSER.private,
    },
    algorithm,
    false,
    ["deriveBits"],
  );
  const serverKey = await subtle.importKey("raw", asPublic, algorithm, false, []);
  const secret = new Uint8Array(
    await subtle.deriveBits({ name: "ECDH", public: serverKey }, browserKey, 256),
  );
  const hmac = async (key: Uint8Array, data: Uint8Array) =>
    new Uint8Array(
      await subtle.sign(
        "HMAC",
        await subtle.importKey("raw", key, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]),
        data,
      ),
    );
  const text = (value: string) => new TextEncoder().encode(value);
  const prkKey = await hmac(fromBase64Url(BROWSER.auth), secret);
  const ikm = await hmac(
    prkKey,
    Buffer.concat([text("WebPush: info\0"), point, asPublic, Uint8Array.of(1)]),
  );
  const prk = await hmac(salt, ikm);
  const cek = (
    await hmac(prk, Buffer.concat([text("Content-Encoding: aes128gcm\0"), Uint8Array.of(1)]))
  ).slice(0, 16);
  const nonce = (
    await hmac(prk, Buffer.concat([text("Content-Encoding: nonce\0"), Uint8Array.of(1)]))
  ).slice(0, 12);
  const plain = new Uint8Array(
    await subtle.decrypt(
      { name: "AES-GCM", iv: nonce },
      await subtle.importKey("raw", cek, "AES-GCM", false, ["decrypt"]),
      body.subarray(86),
    ),
  );
  // The last record ends with its delimiter, 0x02.
  expect(plain.at(-1)).toBe(2);
  return new TextDecoder().decode(plain.subarray(0, -1));
}

describe("sendPush", () => {
  it("delivers a push the browser can read, signed with the household's key", async () => {
    const id = await subscribe("/201/browser-one");
    expect(await sendPush(db, id, MESSAGE, deps)).toBe("sent");

    const push = received.at(-1);
    expect(push?.path).toBe("/201/browser-one");
    expect(push?.headers).toMatchObject({
      "content-encoding": "aes128gcm",
      "content-type": "application/octet-stream",
      ttl: "3600",
      urgency: "normal",
    });
    expect(JSON.parse(await decrypt(push?.body ?? Buffer.alloc(0)))).toEqual(MESSAGE.payload);

    const match =
      /^vapid t=(?<head>[^.]+)\.(?<claims>[^.]+)\.(?<signature>[^,]+), k=(?<k>.+)$/u.exec(
        push?.headers.authorization ?? "",
      );
    const { head = "", claims = "", signature = "", k = "" } = match?.groups ?? {};
    const pair = await pushKeyPair(db, { secret: SECRET });
    expect(k).toBe(pair.publicKey);
    expect(JSON.parse(Buffer.from(claims, "base64url").toString())).toMatchObject({
      aud: origin,
      sub: "https://lantern.example.org",
    });
    const publicKey = await subtle.importKey(
      "raw",
      fromBase64Url(k),
      { name: "ECDSA", namedCurve: "P-256" },
      false,
      ["verify"],
    );
    const signed = new TextEncoder().encode(`${head}.${claims}`);
    expect(
      await subtle.verify(
        { name: "ECDSA", hash: "SHA-256" },
        publicKey,
        fromBase64Url(signature),
        signed,
      ),
    ).toBe(true);
  });

  it("removes a subscription the push service says has ended", async () => {
    for (const status of ["404", "410"]) {
      const id = await subscribe(`/${status}/ended`);
      expect(await sendPush(db, id, MESSAGE, deps)).toBe("gone");
      expect(await db.pushSubscription.count({ where: { id } })).toBe(0);
    }
    // Removed meanwhile, as by signing out while the job waited.
    expect(await sendPush(db, "0190f3a0-0000-7000-8000-00000000dead", MESSAGE, deps)).toBe("gone");
  });

  // pg-boss retries a job that throws; a busy or failing push service may take it later.
  it("leaves a 429 or a 5xx to be retried, and keeps the subscription", async () => {
    for (const status of ["429", "503"]) {
      const id = await subscribe(`/${status}/busy`);
      await expect(sendPush(db, id, MESSAGE, deps)).rejects.toBeInstanceOf(PushRetryError);
      expect(await db.pushSubscription.count({ where: { id } })).toBe(1);
    }
  });

  it("drops a push the push service refuses, keeping the subscription", async () => {
    const id = await subscribe("/403/wrong-key");
    expect(await sendPush(db, id, MESSAGE, deps)).toBe("refused");
    expect(await db.pushSubscription.count({ where: { id } })).toBe(1);
  });

  // SECURITY: a browser chooses the endpoint, so one pointing at the server's own network must never be sent to.
  it("never sends to a private address that isn't allowlisted", async () => {
    const id = await subscribe("/201/inside");
    const before = received.length;
    expect(await sendPush(db, id, MESSAGE, { ...deps, fetch: createGuardedFetch() })).toBe(
      "refused",
    );
    expect(received).toHaveLength(before);
  });
});

describe("notifyUsers", () => {
  it("queues one push per browser of the users named that wants the kind", async () => {
    await db.pushSubscription.deleteMany();
    const wants = await subscribe("/201/jo-phone", {
      prefs: { rewardRequests: true, showDetails: true },
    });
    await subscribe("/201/jo-laptop", { prefs: { rewardRequests: false } });
    const samsPhone = await subscribe("/201/sam-phone", {
      userId: "user-sam",
      prefs: { rewardRequests: true },
    });
    await subscribe("/201/sam-tablet", { userId: "user-sam", prefs: { choreReminders: true } });
    const send = vi.fn<typeof sendJob>(() => Promise.resolve("job"));

    const queued = await notifyUsers(
      db,
      ["user-jo", "user-sam", "user-jo", "user-nobody"],
      "rewardRequests",
      (prefs) => ({
        ...MESSAGE,
        payload: { ...MESSAGE.payload, body: prefs.showDetails ? "Kit: Movie night" : "" },
      }),
      send,
    );
    expect(queued).toBe(2);
    const jobs = send.mock.calls.map(([queue, job, options]) => ({
      queue,
      job: job as SendPushJob,
      retryLimit: options?.retryLimit,
    }));
    expect(jobs.map(({ queue }) => queue)).toEqual([SEND_PUSH_QUEUE, SEND_PUSH_QUEUE]);
    expect(new Map(jobs.map(({ job }) => [job.subscriptionId, job.message.payload.body]))).toEqual(
      new Map([
        [wants, "Kit: Movie night"],
        [samsPhone, ""],
      ]),
    );
    expect(jobs[0]?.retryLimit).toBe(5);
    expect(await notifyUsers(db, [], "rewardRequests", () => MESSAGE, send)).toBe(0);
  });
});
