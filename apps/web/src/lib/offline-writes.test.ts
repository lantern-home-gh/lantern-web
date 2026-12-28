// offline-writes.test.ts: the queue of writes that wait for the server (SPEC Section 4.5), with event writes against a
// stubbed network: offline they queue, show at once, and replay in order with their keys.

// Failures the server can get past are retried and land once; an answer that is final is dropped and the next write
// runs; and a write is never sent while the cache belongs to someone else, or while someone signs in.

import { onlineManager, type QueryClient } from "@tanstack/react-query";
import {
  ApiError,
  IDEMPOTENCY_KEY_HEADER,
  PROBLEM_CONTENT_TYPE,
  Temporal,
  type Calendar,
  type Occurrence,
} from "@app/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as z from "zod";
import { createQueryClient } from "./query-client";
import { queryKeys } from "./query-keys";
import { SIGNING_IN, claimOfflineCache, clearOfflineCache, setCacheOwner } from "./offline-cache";
import {
  ForeignWriteError,
  SERVER_RETRIES,
  isRefused,
  listPendingWrites,
  runOfflineWrite,
  shouldRetry,
  writeLabel,
} from "./offline-writes";
import { EVENT_WRITES, isPendingOccurrence } from "./offline-writes-events";

const CALENDAR = "0190f3a0-0000-7000-8000-00000000000c";
const EVENT = "0190f3a0-0000-7000-8000-00000000000e";
const RANGE = queryKeys.events.range("2032-02-09T00:00:00Z", "2032-02-16T00:00:00Z");

/** The event the server answers a create or a change with. */
const SAVED = {
  id: EVENT,
  calendarId: CALENDAR,
  recurrenceId: null,
  sequence: 0,
  title: "Picnic",
  description: null,
  location: null,
  when: { allDay: false, start: "2032-02-11T12:00:00Z", end: "2032-02-11T14:00:00Z", tzid: "UTC" },
  rrule: null,
  exdates: [],
  membersManual: false,
  memberIds: [],
  source: "local",
  hidden: false,
  exceptions: 0,
};

const occurrence = (title: string): Occurrence => ({
  eventId: EVENT,
  calendarId: CALENDAR,
  sourceEventId: EVENT,
  originalStart: "2032-02-11T12:00:00Z",
  recurring: false,
  title,
  description: null,
  location: null,
  when: {
    allDay: false,
    start: Temporal.Instant.from("2032-02-11T12:00:00Z"),
    end: Temporal.Instant.from("2032-02-11T14:00:00Z"),
    tzid: "UTC",
  },
  memberIds: [],
  color: "lime",
  source: "local",
});

// A problem response, as the server sends one.
const problem = (status: number, code?: string) =>
  new Response(JSON.stringify({ type: "about:blank", title: "Problem", status, code }), {
    status,
    headers: { "Content-Type": PROBLEM_CONTENT_TYPE },
  });

// A create's variables.
const create = (key: string, extra: Record<string, unknown> = {}) => ({
  idempotencyKey: key,
  body: { id: EVENT, calendarId: CALENDAR, title: "Picnic", when: SAVED.when },
  ...extra,
});

let client: QueryClient;
let requests: { method: string; url: string; key: string | null }[];
let answer: (method: string, count: number) => Response;
let storage: Map<string, string>;

beforeEach(() => {
  // The owner lives in localStorage, as in the browser.
  storage = new Map();
  vi.stubGlobal("window", {
    localStorage: {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
      removeItem: (key: string) => storage.delete(key),
    },
  });
  client = createQueryClient();
  // As the provider does: a mounted client resumes paused writes when the online manager says online.
  client.mount();
  client.setQueryData<Calendar[]>(queryKeys.calendars.list, [
    {
      id: CALENDAR,
      kind: "local",
      name: "Family",
      color: "lime",
      visible: true,
      sortOrder: 0,
      defaultMemberIds: [],
      subscription: null,
    } as unknown as Calendar,
  ]);
  client.setQueryData<Occurrence[]>(RANGE, []);
  requests = [];
  answer = (method) =>
    method === "DELETE"
      ? new Response(null, { status: 204 })
      : Response.json(SAVED, { status: method === "POST" ? 201 : 200 });
  vi.stubGlobal(
    "fetch",
    vi.fn((url: string, init: RequestInit) => {
      const method = init.method ?? "GET";
      if (method !== "GET") {
        requests.push({ method, url, key: new Headers(init.headers).get(IDEMPOTENCY_KEY_HEADER) });
        return Promise.resolve(answer(method, requests.length));
      }
      return Promise.resolve(Response.json([]));
    }),
  );
  onlineManager.setOnline(false);
});

afterEach(async () => {
  client.unmount();
  onlineManager.setOnline(true);
  await clearOfflineCache();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  client.clear();
});

describe("queued event writes", () => {
  it("queue offline, show at once as waiting, and replay in order with their keys", async () => {
    const created = await runOfflineWrite(client, EVENT_WRITES.createEvent, create("key-1"));
    const renamed = await runOfflineWrite(client, EVENT_WRITES.updateEvent, {
      idempotencyKey: "key-2",
      id: EVENT,
      body: { title: "Picnic in the park" },
    });
    expect([created, renamed]).toEqual(["queued", "queued"]);
    expect(requests).toEqual([]);
    const [shown] = client.getQueryData<Occurrence[]>(RANGE) ?? [];
    expect(shown?.title).toBe("Picnic in the park");
    expect(shown?.when).toEqual(occurrence("x").when);
    expect(shown !== undefined && isPendingOccurrence(shown)).toBe(true);
    expect(listPendingWrites(client, "event").map((write) => write.key)).toEqual([
      EVENT_WRITES.createEvent,
      EVENT_WRITES.updateEvent,
    ]);

    onlineManager.setOnline(true);
    await vi.waitFor(() => {
      expect(requests).toHaveLength(2);
    });
    expect(requests).toEqual([
      { method: "POST", url: "/api/v1/events", key: "key-1" },
      { method: "PATCH", url: `/api/v1/events/${EVENT}?scope=all`, key: "key-2" },
    ]);
  });

  it("drop a replay the server refuses, and carry on with the next", async () => {
    client.setQueryData<Occurrence[]>(RANGE, [occurrence("Picnic")]);
    void runOfflineWrite(client, EVENT_WRITES.deleteEvent, {
      idempotencyKey: "key-3",
      id: EVENT,
    }).catch(() => undefined);
    void runOfflineWrite(client, EVENT_WRITES.createEvent, create("key-4"));
    // Taken off at once, then put back by the create.
    expect(client.getQueryData<Occurrence[]>(RANGE)?.map((shown) => shown.title)).toEqual([
      "Picnic",
    ]);

    answer = (method) =>
      method === "DELETE" ? problem(404) : Response.json(SAVED, { status: 201 });
    onlineManager.setOnline(true);
    await vi.waitFor(() => {
      expect(requests.map((request) => request.method)).toEqual(["DELETE", "POST"]);
    });
    const failed = client
      .getMutationCache()
      .getAll()
      .find((mutation) => mutation.state.status === "error");
    expect(isRefused(failed?.state.error)).toBe(true);
  });

  // A 503 while the server restarts used to be final, so the write was lost (#219).
  it("retry a write the server failed on, and save it once, with the same key", async () => {
    answer = (method, count) => (count === 1 ? problem(503) : answer201(method));
    onlineManager.setOnline(true);
    await expect(runOfflineWrite(client, EVENT_WRITES.createEvent, create("key-5"))).resolves.toBe(
      "saved",
    );
    expect(requests.map((request) => request.key)).toEqual(["key-5", "key-5"]);
  });

  it("retry a lost race (409 retry) and a key still being processed (422 idempotency_pending)", async () => {
    answer = (method, count) =>
      count === 1
        ? problem(409, "retry")
        : count === 2
          ? problem(422, "idempotency_pending")
          : answer201(method);
    onlineManager.setOnline(true);
    await expect(runOfflineWrite(client, EVENT_WRITES.createEvent, create("key-6"))).resolves.toBe(
      "saved",
    );
    expect(requests).toHaveLength(3);
  });
});

// A create's success.
const answer201 = (method: string) =>
  method === "DELETE" ? new Response(null, { status: 204 }) : Response.json(SAVED, { status: 201 });

describe("shouldRetry", () => {
  const api = (status: number, code?: string) =>
    new ApiError({ type: "about:blank", title: "Problem", status, code: code ?? "x" });

  it("retries network failures and 401s without limit", () => {
    expect(shouldRetry(10_000, new TypeError("Failed to fetch"))).toBe(true);
    expect(shouldRetry(10_000, new DOMException("Timed out", "TimeoutError"))).toBe(true);
    expect(shouldRetry(10_000, api(401))).toBe(true);
  });

  it("retries server failures about 10 minutes, then gives up", () => {
    expect(shouldRetry(SERVER_RETRIES - 1, api(503))).toBe(true);
    expect(shouldRetry(SERVER_RETRIES, api(503))).toBe(false);
    expect(shouldRetry(SERVER_RETRIES - 1, api(409, "retry"))).toBe(true);
    expect(shouldRetry(0, api(422, "idempotency_pending"))).toBe(true);
  });

  it("treats every other answer, and someone else's write, as final", () => {
    expect(shouldRetry(0, api(404))).toBe(false);
    expect(shouldRetry(0, api(409, "exists"))).toBe(false);
    expect(shouldRetry(0, api(422, "validation"))).toBe(false);
    expect(shouldRetry(0, new ForeignWriteError())).toBe(false);
    expect(isRefused(api(401))).toBe(false);
    expect(isRefused(new ForeignWriteError())).toBe(false);
  });

  // A 2xx body that failed its schema was retried without limit, holding every queued write behind it (#1351).
  it("gives up at once, with a notice, on an answer that doesn't read", () => {
    const unreadable = z.object({ id: z.uuid() }).safeParse({ id: 1 }).error;
    expect(shouldRetry(0, unreadable)).toBe(false);
    expect(shouldRetry(0, new SyntaxError("Unexpected token"))).toBe(false);
    expect(isRefused(unreadable)).toBe(true);
    expect(isRefused(new SyntaxError("Unexpected token"))).toBe(true);
  });
});

describe("one owner per queue", () => {
  // Someone else signed in on this browser after the write was queued: sending it would make it theirs.
  it("never sends a write stamped for someone else, without a notice, and runs the next", async () => {
    await claimOfflineCache("user:b", () => undefined);
    onlineManager.setOnline(true);
    await expect(
      runOfflineWrite(client, EVENT_WRITES.createEvent, create("key-7", { owner: "user:a" })),
    ).rejects.toBeInstanceOf(ForeignWriteError);
    await expect(
      runOfflineWrite(client, EVENT_WRITES.createEvent, create("key-8", { owner: "user:b" })),
    ).resolves.toBe("saved");
    expect(requests.map((request) => request.key)).toEqual(["key-8"]);
  });

  it("sends a write queued before writes were stamped", async () => {
    await claimOfflineCache("user:b", () => undefined);
    onlineManager.setOnline(true);
    await expect(runOfflineWrite(client, EVENT_WRITES.createEvent, create("key-9"))).resolves.toBe(
      "saved",
    );
  });

  it("uses the owner this tab claimed when localStorage throws", async () => {
    vi.stubGlobal("window", {
      localStorage: {
        getItem: () => {
          throw new Error("denied");
        },
        setItem: () => {
          throw new Error("denied");
        },
        removeItem: () => {
          throw new Error("denied");
        },
      },
    });
    await claimOfflineCache("user:b", () => undefined);
    onlineManager.setOnline(true);
    await expect(
      runOfflineWrite(client, EVENT_WRITES.createEvent, create("key-10", { owner: "user:a" })),
    ).rejects.toBeInstanceOf(ForeignWriteError);
    await expect(
      runOfflineWrite(client, EVENT_WRITES.createEvent, create("key-11", { owner: "user:b" })),
    ).resolves.toBe("saved");
  });

  // Between the new session's cookie arriving and the login form naming its owner, nothing may go out.
  it("holds writes while someone signs in, then sends them for the same person", async () => {
    setCacheOwner(SIGNING_IN);
    onlineManager.setOnline(true);
    const write = runOfflineWrite(
      client,
      EVENT_WRITES.createEvent,
      create("key-12", { owner: "user:a" }),
    );
    await vi.waitFor(() => {
      const [mutation] = client.getMutationCache().getAll();
      expect(mutation?.state.failureCount).toBeGreaterThan(0);
    });
    expect(requests).toEqual([]);
    setCacheOwner("user:a");
    await expect(write).resolves.toBe("saved");
    expect(requests.map((request) => request.key)).toEqual(["key-12"]);
  });
});

describe("writeLabel", () => {
  it("reads the label first, then a body's title, then the input's", () => {
    expect(writeLabel({ label: "Milk", body: { title: "x" } })).toBe("Milk");
    expect(writeLabel({ body: { title: "Picnic" } })).toBe("Picnic");
    expect(writeLabel({ title: "Piano" })).toBe("Piano");
    expect(writeLabel({})).toBeUndefined();
  });
});
