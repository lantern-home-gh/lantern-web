// idempotency.int.test.ts: the route wrapper's Idempotency-Key handling end to end.

// A duplicate returns the stored response without a second write, a duplicate during the write is told to try again, a
// write slower than the old 30-second transaction still answers and replays, a mismatched body is 422, keys are per
// principal, an anonymous request can't keep one, a replayed 204 stays empty, and a 500 or a lost race isn't stored.

process.env.APP_BASE_URL = "http://localhost:3000";
process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";

import { createHash } from "node:crypto";
import { ConflictError, getDb, type Principal } from "@app/core";
import { IDEMPOTENCY_KEY_HEADER, PROBLEM_CONTENT_TYPE } from "@app/shared";
import { afterAll, describe, expect, it } from "vitest";
import * as z from "zod";
import type { PrincipalResolver } from "./principal";
import { defineRoute, json, noContent, type NextRouteContext, type RouteHandler } from "./route";

const db = getDb();
const PRINCIPAL_HEADER = "x-test-principal";
const jo: Principal = { kind: "user", userId: "jo", memberId: "m-jo", role: "admin" };
const sam: Principal = { kind: "user", userId: "sam", memberId: "m-sam", role: "adult" };

// Reads the principal from a test header, so each request says who sends it.
const resolver: PrincipalResolver = (request) => {
  const header = request.headers.get(PRINCIPAL_HEADER);
  return Promise.resolve(header === null ? null : (JSON.parse(header) as Principal));
};

afterAll(async () => {
  await db.$disconnect();
});

/**
 * Sends a request through a handler.
 *
 * @param handler - The route.
 * @param options - The principal, body, key, and method.
 * @param options.principal - Who sends it; nobody when absent.
 * @param options.body - Sent as JSON.
 * @param options.key - The Idempotency-Key.
 * @param options.method - Defaults to POST.
 * @returns The response.
 */
function send(
  handler: RouteHandler,
  options: { principal?: Principal; body?: unknown; key?: string; method?: string } = {},
): Promise<Response> {
  const headers = new Headers();
  if (options.principal !== undefined) {
    headers.set(PRINCIPAL_HEADER, JSON.stringify(options.principal));
  }
  if (options.key !== undefined) headers.set(IDEMPOTENCY_KEY_HEADER, options.key);
  if (options.body !== undefined) headers.set("content-type", "application/json");
  const context: NextRouteContext = { params: Promise.resolve({}) };
  return handler(
    new Request("http://localhost:3000/api/v1/things", {
      method: options.method ?? "POST",
      headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
    }),
    context,
  );
}

/**
 * A route that counts its writes and answers 201 with the count.
 *
 * @param delayMs - How long each write takes.
 * @returns The handler and its counter.
 */
function countingRoute(delayMs = 0) {
  const counter = { writes: 0 };
  const handler = defineRoute<{ title: string }>(
    {
      method: "POST",
      auth: "public",
      body: z.object({ title: z.string() }),
      handler: async ({ body }) => {
        counter.writes += 1;
        await new Promise((resolve) => {
          setTimeout(resolve, delayMs);
        });
        return json({ title: body.title, write: counter.writes }, 201);
      },
    },
    { resolvers: [resolver] },
  );
  return { handler, counter };
}

describe("Idempotency-Key", () => {
  it("returns the stored response for a duplicate, without a second write", async () => {
    const { handler, counter } = countingRoute();
    const first = await send(handler, { principal: jo, body: { title: "a" }, key: "key-1" });
    const second = await send(handler, { principal: jo, body: { title: "a" }, key: "key-1" });
    expect(first.status).toBe(201);
    expect(second.status).toBe(201);
    expect(await first.json()).toEqual({ title: "a", write: 1 });
    expect(await second.json()).toEqual({ title: "a", write: 1 });
    expect(second.headers.get("Content-Type")).toContain("application/json");
    expect(counter.writes).toBe(1);
  });

  // #1340: the write holds no transaction, so a duplicate doesn't wait on the row's lock; the offline queue retries it.
  it("answers idempotency_pending to a duplicate sent while the first is still running", async () => {
    let started!: () => void;
    let release!: () => void;
    const running = new Promise<void>((resolve) => {
      started = resolve;
    });
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let writes = 0;
    const gated = defineRoute(
      {
        method: "POST",
        auth: "required",
        handler: async () => {
          writes += 1;
          started();
          await gate;
          return json({ write: writes }, 201);
        },
      },
      { resolvers: [resolver] },
    );
    const first = send(gated, { principal: jo, key: "key-2" });
    await running;
    const duplicate = await send(gated, { principal: jo, key: "key-2" });
    expect(duplicate.status).toBe(422);
    expect(((await duplicate.json()) as { code: string }).code).toBe("idempotency_pending");
    release();
    expect((await first).status).toBe(201);
    const replay = await send(gated, { principal: jo, key: "key-2" });
    expect(replay.status).toBe(201);
    expect(await replay.json()).toEqual({ write: 1 });
    expect(writes).toBe(1);
  });

  // #1340: the key's transaction expired after 30 seconds, so a slow local model's write answered 500 after it had
  // committed. Sleeping past that limit is the only way to show it's gone.
  it("answers a write slower than the old 30-second limit, and replays its outcome", async () => {
    const { handler, counter } = countingRoute(31_000);
    const first = await send(handler, { principal: jo, body: { title: "slow" }, key: "key-11" });
    expect(first.status).toBe(201);
    expect(await first.json()).toEqual({ title: "slow", write: 1 });
    const replay = await send(handler, { principal: jo, body: { title: "slow" }, key: "key-11" });
    expect(replay.status).toBe(201);
    expect(await replay.json()).toEqual({ title: "slow", write: 1 });
    expect(counter.writes).toBe(1);
  }, 60_000);

  it("rejects the same key with a different body", async () => {
    const { handler, counter } = countingRoute();
    await send(handler, { principal: jo, body: { title: "c" }, key: "key-3" });
    const other = await send(handler, { principal: jo, body: { title: "changed" }, key: "key-3" });
    expect(other.status).toBe(422);
    expect(other.headers.get("Content-Type")).toBe(PROBLEM_CONTENT_TYPE);
    expect(((await other.json()) as { code: string }).code).toBe("idempotency_mismatch");
    expect(counter.writes).toBe(1);
  });

  it("keeps keys per principal, and none for anonymous requests", async () => {
    const { handler, counter } = countingRoute();
    await send(handler, { principal: jo, body: { title: "d" }, key: "key-4" });
    await send(handler, { principal: sam, body: { title: "d" }, key: "key-4" });
    expect(counter.writes).toBe(2);
    await send(handler, { body: { title: "d" }, key: "key-5" });
    await send(handler, { body: { title: "d" }, key: "key-5" });
    expect(counter.writes).toBe(4);
    expect(await db.idempotencyKey.count({ where: { key: "key-5" } })).toBe(0);
  });

  it("refuses an unusable key with 400", async () => {
    const { handler, counter } = countingRoute();
    const bad = await send(handler, { principal: jo, body: { title: "e" }, key: "x".repeat(201) });
    expect(bad.status).toBe(400);
    expect(counter.writes).toBe(0);
  });

  it("replays a 204 as an empty 204 and a 4xx as the same problem", async () => {
    let deletes = 0;
    const remove = defineRoute(
      {
        method: "DELETE",
        auth: "required",
        handler: () => {
          deletes += 1;
          return noContent();
        },
      },
      { resolvers: [resolver] },
    );
    const first = await send(remove, { principal: jo, key: "key-6", method: "DELETE" });
    const second = await send(remove, { principal: jo, key: "key-6", method: "DELETE" });
    expect([first.status, second.status]).toEqual([204, 204]);
    expect(await second.text()).toBe("");
    expect(deletes).toBe(1);

    const { handler, counter } = countingRoute();
    const invalid = await send(handler, { principal: jo, body: { nope: 1 }, key: "key-7" });
    const again = await send(handler, { principal: jo, body: { nope: 1 }, key: "key-7" });
    expect([invalid.status, again.status]).toEqual([400, 400]);
    expect(again.headers.get("Content-Type")).toBe(PROBLEM_CONTENT_TYPE);
    expect(counter.writes).toBe(0);
  });

  it("doesn't store a 500, so the retry runs again", async () => {
    let attempts = 0;
    const flaky = defineRoute(
      {
        method: "POST",
        auth: "required",
        handler: () => {
          attempts += 1;
          if (attempts === 1) throw new Error("boom");
          return json({ ok: true }, 201);
        },
      },
      { resolvers: [resolver] },
    );
    const first = await send(flaky, { principal: jo, key: "key-8" });
    const second = await send(flaky, { principal: jo, key: "key-8" });
    expect([first.status, second.status]).toEqual([500, 201]);
    expect(attempts).toBe(2);
  });

  // A transaction that lost a serialization race answers 409 `retry`. Stored, it would answer every retry of the key
  // with the same 409, and a queued write could never land (#219).
  it("doesn't store a 409 retry, so the same key runs again", async () => {
    let attempts = 0;
    const racing = defineRoute(
      {
        method: "POST",
        auth: "required",
        handler: () => {
          attempts += 1;
          if (attempts === 1) throw new ConflictError("Lost a race; try again.", "retry");
          return json({ ok: true }, 201);
        },
      },
      { resolvers: [resolver] },
    );
    const first = await send(racing, { principal: jo, key: "key-9" });
    const second = await send(racing, { principal: jo, key: "key-9" });
    expect([first.status, second.status]).toEqual([409, 201]);
    expect(attempts).toBe(2);
    const replay = await send(racing, { principal: jo, key: "key-9" });
    expect(replay.status).toBe(201);
    expect(attempts).toBe(2);
  });

  it("stores any other 409, so a retry gets the same answer", async () => {
    let attempts = 0;
    const taken = defineRoute(
      {
        method: "POST",
        auth: "required",
        handler: () => {
          attempts += 1;
          throw new ConflictError("That name is taken.", "exists");
        },
      },
      { resolvers: [resolver] },
    );
    const first = await send(taken, { principal: jo, key: "key-10" });
    const second = await send(taken, { principal: jo, key: "key-10" });
    expect([first.status, second.status]).toEqual([409, 409]);
    expect(attempts).toBe(1);
  });

  // The fingerprint was a bare SHA-256 of the body, so a PIN sent with a key could be cracked from the database or a
  // backup in under a second (#1355).
  it("keeps a fingerprint that isn't a plain hash of the body", async () => {
    const { handler } = countingRoute();
    await send(handler, { principal: jo, body: { title: "4821" }, key: "key-12" });
    const row = await db.idempotencyKey.findFirstOrThrow({ where: { key: "key-12" } });
    const plain = createHash("sha256")
      .update(`POST\n/api/v1/things\n${JSON.stringify({ title: "4821" })}`)
      .digest("hex");
    expect(row.requestHash).toMatch(/^[0-9a-f]{64}$/);
    expect(row.requestHash).not.toBe(plain);
  });

  // A stored answer kept a new upload link's token or a feed's link in plain text for a week (#1355).
  it("keeps nothing for a route whose answer is a secret, and runs a repeat again", async () => {
    let made = 0;
    const secretRoute = defineRoute(
      {
        method: "POST",
        auth: "required",
        secretResponse: true,
        handler: () => {
          made += 1;
          return { token: `secret-${String(made)}` };
        },
      },
      { resolvers: [resolver] },
    );
    const first = await send(secretRoute, { principal: jo, key: "key-13" });
    const second = await send(secretRoute, { principal: jo, key: "key-13" });
    expect(await first.json()).toEqual({ token: "secret-1" });
    expect(await second.json()).toEqual({ token: "secret-2" });
    expect(await db.idempotencyKey.count({ where: { key: "key-13" } })).toBe(0);
  });
});
