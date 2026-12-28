// route.int.test.ts: GET /api/v1/stream rejects anonymous requests, and for a signed-in principal opens an event
// stream.

// The stream confirms itself, names the server's build in a `hello`, relays a committed notice as a `changed` event,
// keeps itself alive with comments, and closes when the principal stops resolving.

import {
  ANONYMOUS,
  ChangeListener,
  createLogger,
  getDb,
  publishChange,
  type Principal,
} from "@app/core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PrincipalResolver } from "@/server/principal";
import { createStreamRoute } from "./route";

const db = getDb();
const user: Principal = { kind: "user", userId: "u1", memberId: "m1", role: "admin" };
let listener: ChangeListener;

beforeAll(async () => {
  listener = new ChangeListener({
    connectionString: process.env.DATABASE_URL ?? "",
    logger: createLogger("stream-test"),
  });
  await listener.start();
});

afterAll(async () => {
  await listener.stop();
  await db.$disconnect();
});

/**
 * A route whose principal comes from a stub that may change its mind between calls.
 *
 * @param principals - What each successive resolution returns; the last one repeats.
 * @param timers - The intervals.
 * @param timers.heartbeatMs - Between heartbeat comments.
 * @param timers.recheckMs - Between principal checks.
 * @returns The handler.
 */
function route(principals: Principal[], timers: { heartbeatMs?: number; recheckMs?: number } = {}) {
  const resolver: PrincipalResolver = () => {
    const next = principals.length > 1 ? principals.shift() : principals[0];
    return Promise.resolve(next ?? ANONYMOUS);
  };
  return createStreamRoute({
    listener: () => listener,
    resolvers: [resolver],
    heartbeatMs: timers.heartbeatMs ?? 60_000,
    recheckMs: timers.recheckMs ?? 60_000,
    build: "abc1234",
  });
}

/**
 * Reads the stream until the text contains what's expected, or two seconds pass.
 *
 * @param reader - The body reader.
 * @param expected - The text to wait for.
 * @returns Everything read so far.
 * @throws Error on timeout or on the stream ending first.
 */
async function readUntil(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  expected: string,
): Promise<string> {
  const decoder = new TextDecoder();
  let text = "";
  const deadline = Date.now() + 2000;
  while (!text.includes(expected)) {
    const timeout = new Promise<never>((_, reject) => {
      setTimeout(
        () => {
          reject(
            new Error(
              `Timed out waiting for ${JSON.stringify(expected)}; got ${JSON.stringify(text)}`,
            ),
          );
        },
        Math.max(0, deadline - Date.now()),
      );
    });
    const chunk = await Promise.race([reader.read(), timeout]);
    if (chunk.done) {
      throw new Error(
        `The stream ended before ${JSON.stringify(expected)}; got ${JSON.stringify(text)}`,
      );
    }
    text += decoder.decode(chunk.value, { stream: true });
  }
  return text;
}

const context = { params: Promise.resolve({}) };

/**
 * The body reader of an open stream.
 *
 * @param response - The stream response.
 * @returns Its reader.
 * @throws Error for a response without a body.
 */
function readerOf(response: Response): ReadableStreamDefaultReader<Uint8Array> {
  if (response.body === null) throw new Error("The response has no body.");
  return response.body.getReader();
}

/**
 * Opens the stream.
 *
 * @param handler - The route.
 * @param signal - Aborts the request.
 * @returns The response.
 */
function open(handler: ReturnType<typeof route>, signal?: AbortSignal): Promise<Response> {
  return handler(new Request("http://localhost:3000/api/v1/stream", { signal }), context);
}

describe("GET /api/v1/stream", () => {
  it("answers 401 without a principal", async () => {
    const response = await open(route([ANONYMOUS]));
    expect(response.status).toBe(401);
  });

  it("opens an event stream, names the build, and relays a committed notice", async () => {
    const controller = new AbortController();
    const response = await open(route([user]), controller.signal);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("text/event-stream; charset=utf-8");
    expect(response.headers.get("x-accel-buffering")).toBe("no");
    const reader = readerOf(response);
    const opening = await readUntil(reader, '"}\n\n');
    expect(opening).toContain(': connected\n\nevent: hello\ndata: {"build":"abc1234"}\n\n');

    await db.$transaction(async (tx) => {
      await publishChange(tx, ["member"], ["m1"]);
    });
    const text = await readUntil(reader, "\n\n");
    expect(text).toContain('event: changed\ndata: {"entities":["member"],"ids":["m1"]}\n\n');
    controller.abort();
    await expect(reader.read()).resolves.toEqual({ done: true, value: undefined });
  });

  it("sends heartbeat comments", async () => {
    const controller = new AbortController();
    const response = await open(route([user], { heartbeatMs: 20 }), controller.signal);
    const reader = readerOf(response);
    await readUntil(reader, ": ping\n\n");
    controller.abort();
  });

  // A stream opened while a member's PIN elevated the display wasn't told of its revocation until the five-minute check
  // closed it without a word (#1357).
  it("tells an elevated display of its revocation at once", async () => {
    const elevated: Principal = {
      kind: "device-elevated",
      deviceId: "d1",
      memberId: "m1",
      role: "admin",
    };
    const response = await open(route([elevated, ANONYMOUS]));
    const reader = readerOf(response);
    await readUntil(reader, '"}\n\n');
    await db.$transaction(async (tx) => {
      await publishChange(tx, ["device"], ["d1"]);
    });
    const text = await readUntil(reader, "event: revoked");
    expect(text).toContain("event: revoked\ndata: {}\n\n");
  });

  it("closes when the principal no longer resolves", async () => {
    const response = await open(route([user, ANONYMOUS], { recheckMs: 20 }));
    const reader = readerOf(response);
    await readUntil(reader, ": connected\n\n");
    const deadline = Date.now() + 2000;
    let done = false;
    while (!done) {
      if (Date.now() > deadline) throw new Error("The stream stayed open.");
      done = (await reader.read()).done;
    }
    expect(done).toBe(true);
  });
});
