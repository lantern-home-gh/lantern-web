// offline-cache.test.ts: the offline cache: its serialisation, which keeps Temporal values and writes in flight; what
// it keeps through failing refetches; whose it is; and the demo's cache, kept in one tab.

import { IDEMPOTENCY_KEY_HEADER, Temporal } from "@app/shared";
import type { PersistedClient } from "@tanstack/react-query-persist-client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { QueryClient, QueryObserver, dehydrate, hydrate } from "@tanstack/react-query";
import {
  CACHE_MAX_AGE_MS,
  claimOfflineCache,
  clearOfflineCache,
  deserializeCache,
  forgetLastOwner,
  keepCacheOnSignIn,
  keptByUnpairedDisplay,
  readCacheOwner,
  restoreForAge,
  restoreForVersion,
  serializeCache,
  shouldPersistQuery,
} from "./offline-cache";
import { createQueryClient } from "./query-client";
import { isOfflineWrite, runOfflineWrite } from "./offline-writes";
import { EVENT_WRITES } from "./offline-writes-events";

describe("serializeCache and deserializeCache", () => {
  it("bring Temporal values back as Temporal values", () => {
    const occurrence = {
      title: "Piano",
      when: {
        allDay: false,
        start: Temporal.Instant.from("2032-02-11T16:00:00Z"),
        end: Temporal.Instant.from("2032-02-11T16:45:00Z"),
      },
      birthday: Temporal.PlainDate.from("2018-02-28"),
      note: { $temporal: "not ours" },
    };
    const client = {
      timestamp: 1,
      buster: "1",
      clientState: {
        mutations: [],
        queries: [{ queryKey: ["event"], queryHash: "x", state: { data: [occurrence] } }],
      },
    } as unknown as PersistedClient;
    const restored = deserializeCache(serializeCache(client));
    const [query] = restored.clientState.queries;
    const [back] = query?.state.data as (typeof occurrence)[];
    expect(back?.when.start).toBeInstanceOf(Temporal.Instant);
    expect(back?.when.start.equals(occurrence.when.start)).toBe(true);
    expect(back?.birthday).toBeInstanceOf(Temporal.PlainDate);
    expect(back?.birthday.toString()).toBe("2018-02-28");
    expect(back?.note).toEqual({ $temporal: "not ours" });
  });
});

describe("restoreForVersion", () => {
  // A cache from before a shape change may lack what the screens now read (#787), while its writes must still be sent.
  it("DSP-8: keeps another version's queued writes and drops its queries", () => {
    const client = {
      timestamp: 1,
      buster: "1",
      clientState: {
        mutations: [
          { mutationKey: ["chores", "complete"], state: { status: "pending", isPaused: true } },
        ],
        queries: [
          { queryKey: ["chores", "day"], queryHash: "x", state: { data: { columns: [] } } },
        ],
      },
    } as unknown as PersistedClient;
    const restored = restoreForVersion(client, "2");
    expect(restored.buster).toBe("2");
    expect(restored.clientState.queries).toEqual([]);
    expect(restored.clientState.mutations).toBe(client.clientState.mutations);
  });

  it("leaves this version's cache as it is", () => {
    const client = {
      timestamp: 1,
      buster: "2",
      clientState: { mutations: [], queries: [] },
    } as unknown as PersistedClient;
    expect(restoreForVersion(client, "2")).toBe(client);
  });
});

describe("restoreForAge", () => {
  const NOW = 1_900_000_000_000;
  const saved = (timestamp: number) =>
    ({
      timestamp,
      buster: "4",
      clientState: {
        mutations: [
          { mutationKey: ["chores", "complete"], state: { status: "pending", isPaused: true } },
        ],
        queries: [
          { queryKey: ["chores", "day"], queryHash: "x", state: { data: { columns: [] } } },
        ],
      },
    }) as unknown as PersistedClient;

  // TanStack throws a cache past its maxAge away whole, and the writes queued in it went without a word (#1341).
  it("DSP-8: keeps the queued writes of a cache older than a week, drops its queries, and dates it now", () => {
    const client = saved(NOW - CACHE_MAX_AGE_MS - 1);
    const restored = restoreForAge(client, NOW);
    expect(restored.timestamp).toBe(NOW);
    expect(restored.clientState.queries).toEqual([]);
    expect(restored.clientState.mutations).toBe(client.clientState.mutations);
    expect(restored.buster).toBe("4");
  });

  it("leaves a cache within the week as it is", () => {
    const client = saved(NOW - CACHE_MAX_AGE_MS);
    expect(restoreForAge(client, NOW)).toBe(client);
  });
});

describe("shouldPersistQuery", () => {
  // Offline, every refetch fails; a query that keeps its last answer must stay in the cache through the next save.
  it("keeps a query with data even when its latest refetch failed, and leaves out one with none", async () => {
    const client = new QueryClient();
    const failing = { queryFn: () => Promise.reject(new Error("offline")), retry: false } as const;
    client.setQueryData(["event", "range"], [1]);
    await client
      .query({ queryKey: ["event", "range"], ...failing, staleTime: 0 })
      .catch(() => undefined);
    await client.query({ queryKey: ["member"], ...failing }).catch(() => undefined);
    const range = client.getQueryCache().find({ queryKey: ["event", "range"] });
    const member = client.getQueryCache().find({ queryKey: ["member"] });
    if (range === undefined || member === undefined) throw new Error("Both queries are cached.");
    expect(range.state.status).toBe("error");
    expect(shouldPersistQuery(range)).toBe(true);
    expect(shouldPersistQuery(member)).toBe(false);
  });
});

describe("a write in flight at a reload", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  // Only paused writes were saved, so one whose request was under way when the page went was lost (#219).
  it("is saved as paused, and resumes after the reload with its key", async () => {
    const sent: (string | null)[] = [];
    // The first page's request never comes back.
    vi.stubGlobal(
      "fetch",
      vi.fn(
        () =>
          new Promise<Response>(() => {
            // Never settles.
          }),
      ),
    );
    const before = createQueryClient();
    before.mount();
    void runOfflineWrite(before, EVENT_WRITES.deleteEvent, {
      idempotencyKey: "key-1",
      id: "0190f3a0-0000-7000-8000-00000000000e",
    }).catch(() => undefined);
    await vi.waitFor(() => {
      expect(before.getMutationCache().getAll()[0]?.state.status).toBe("pending");
    });
    const saved = serializeCache({
      timestamp: 1,
      buster: "1",
      clientState: dehydrate(before, {
        shouldDehydrateMutation: (mutation) =>
          isOfflineWrite(mutation) && mutation.state.status === "pending",
      }),
    });
    before.unmount();

    vi.stubGlobal(
      "fetch",
      vi.fn((_url: string, init: RequestInit) => {
        sent.push(new Headers(init.headers).get(IDEMPOTENCY_KEY_HEADER));
        return Promise.resolve(new Response(null, { status: 204 }));
      }),
    );
    const after = createQueryClient();
    hydrate(after, deserializeCache(saved).clientState);
    expect(after.getMutationCache().getAll()[0]?.state.isPaused).toBe(true);
    await after.resumePausedMutations();
    expect(sent).toEqual(["key-1"]);
  });
});

describe("the cache's owner", () => {
  let storage: Map<string, string>;
  beforeEach(() => {
    storage = new Map();
    vi.stubGlobal("window", {
      localStorage: {
        getItem: (key: string) => storage.get(key) ?? null,
        setItem: (key: string, value: string) => storage.set(key, value),
        removeItem: (key: string) => storage.delete(key),
      },
    });
  });
  afterEach(async () => {
    await clearOfflineCache();
    vi.unstubAllGlobals();
  });

  it("is claimed by the first principal, and claiming it for another empties memory", async () => {
    const cleared = vi.fn();
    await claimOfflineCache("user:a", cleared);
    expect(readCacheOwner()).toBe("user:a");
    expect(cleared).not.toHaveBeenCalled();
    await claimOfflineCache("user:a", cleared);
    expect(cleared).not.toHaveBeenCalled();
    await claimOfflineCache("device:d", cleared);
    expect(readCacheOwner()).toBe("device:d");
    expect(cleared).toHaveBeenCalledOnce();
  });

  // Claimed once the screens had mounted, emptying memory with `client.clear()` stranded a read still in flight: the
  // query left the cache under its observer and stayed pending, so the screen showed Loading for good (#1387). The
  // new owner's own record must stay as it is: reset, the shell that waits on it would unmount every screen.
  it("claimed for someone else, leaves a read in flight fetching again rather than pending forever", async () => {
    await claimOfflineCache("user:a", () => undefined);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    let answerLate: (value: string) => void = () => undefined;
    const answers = [
      new Promise<string>((resolve) => {
        answerLate = resolve;
      }),
      Promise.resolve("b's chores"),
    ];
    const observer = new QueryObserver(client, {
      queryKey: ["chores"],
      queryFn: () => answers.shift() ?? Promise.reject(new Error("asked a third time")),
    });
    const unsubscribe = observer.subscribe(() => undefined);
    expect(observer.getCurrentResult()).toMatchObject({
      status: "pending",
      fetchStatus: "fetching",
    });
    // The new owner's record, which the claim's owner was read from.
    const fetchMe = vi.fn(() => Promise.resolve("b"));
    client.setQueryData(["me"], "b");
    const meObserver = new QueryObserver(client, {
      queryKey: ["me"],
      queryFn: fetchMe,
      staleTime: Infinity,
    });
    const unsubscribeMe = meObserver.subscribe(() => undefined);
    // What the last owner left: answers no screen shows now, one under the kept record's key, and a queued write.
    client.setQueryData(["lists"], "a's lists");
    client.setQueryData(["me", "onboarding"], "a's onboarding");
    client.getMutationCache().build(client, { mutationKey: ["offline-write", "createEvent"] });

    await claimOfflineCache("user:b", () => {
      forgetLastOwner(client, ["me"]);
    });

    await vi.waitFor(() => {
      expect(observer.getCurrentResult()).toMatchObject({ status: "success", data: "b's chores" });
    });
    // The first read's answer, arriving after the claim, was the last owner's and is ignored. A macrotask, so its
    // whole chain reaches the observer before the check if it isn't.
    answerLate("a's chores");
    await new Promise((resolve) => {
      setTimeout(resolve, 0);
    });
    expect(observer.getCurrentResult().data).toBe("b's chores");
    expect(meObserver.getCurrentResult()).toMatchObject({ status: "success", data: "b" });
    expect(fetchMe).not.toHaveBeenCalled();
    expect(client.getQueryData(["lists"])).toBeUndefined();
    expect(client.getQueryData(["me", "onboarding"])).toBeUndefined();
    expect(client.getMutationCache().getAll()).toEqual([]);
    unsubscribeMe();
    unsubscribe();
  });

  // A session that ran out sends its owner back to /login; what they queued must still go once they're back.
  it("is kept on sign-in only for the same person", () => {
    expect(keepCacheOnSignIn("user:a", "a")).toBe(true);
    expect(keepCacheOnSignIn("user:a", "b")).toBe(false);
    expect(keepCacheOnSignIn("device:a", "a")).toBe(false);
    expect(keepCacheOnSignIn(null, "a")).toBe(false);
  });
});

describe("keptByUnpairedDisplay", () => {
  // A display revoked while it was off never heard of it, and kept every photo behind its pairing screen. Someone
  // signed in who opens /display gets the same screen, and mustn't lose what they queued.
  it("DSP-8: erases what a display left, and nobody else's cache", () => {
    expect(keptByUnpairedDisplay("device:d")).toBe(true);
    expect(keptByUnpairedDisplay("user:a")).toBe(false);
    expect(keptByUnpairedDisplay("signing-in")).toBe(false);
    expect(keptByUnpairedDisplay(null)).toBe(false);
  });
});

describe("clearOfflineCache", () => {
  // Cache Storage is the origin's, not the person's: the next person to sign in mustn't see the last one's photos.
  it("DSP-8: deletes the service worker's photo cache", async () => {
    const deleted: string[] = [];
    vi.stubGlobal("caches", {
      delete: (name: string) => {
        deleted.push(name);
        return Promise.resolve(true);
      },
    });
    await clearOfflineCache();
    expect(deleted).toEqual(["lantern-media"]);
    vi.unstubAllGlobals();
  });
});

describe("a cache kept in this tab alone", () => {
  // The module's mode lasts for the page's life, so each test takes a fresh copy of it.
  let storage: Map<string, string>;
  beforeEach(() => {
    vi.resetModules();
    storage = new Map();
    vi.stubGlobal("window", {
      localStorage: {
        getItem: (key: string) => storage.get(key) ?? null,
        setItem: (key: string, value: string) => storage.set(key, value),
        removeItem: (key: string) => storage.delete(key),
      },
    });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  // The demo in a second tab took the owner every tab shares, so the first tab's writes failed the owner check and
  // were dropped without a word: an add cleared its field and showed nothing (#1387).
  it("keeps its owner whatever another tab claims, and still sends its own writes", async () => {
    const cache = await import("./offline-cache");
    const { sendQueued } = await import("./offline-writes");
    cache.keepOfflineCacheInTab();
    // Another tab's demo, before and after this one claims.
    storage.set("lantern.cacheOwner", "user:other");
    const cleared = vi.fn();
    await cache.claimOfflineCache("user:a", cleared);
    storage.set("lantern.cacheOwner", "user:another");
    expect(cache.readCacheOwner()).toBe("user:a");
    expect(cleared).not.toHaveBeenCalled();
    expect(storage.get("lantern.cacheOwner")).toBe("user:another");
    await expect(
      sendQueued({ idempotencyKey: "key-1", owner: "user:a" }, () => Promise.resolve("sent")),
    ).resolves.toBe("sent");
    await cache.clearOfflineCache();
    expect(cache.readCacheOwner()).toBeNull();
    expect(storage.get("lantern.cacheOwner")).toBe("user:another");
  });

  // IndexedDB is the origin's: a cache kept there would be restored by the next tab or load, another demo's.
  it("is never persisted or restored", async () => {
    const cache = await import("./offline-cache");
    const open = vi.fn(() => {
      throw new Error("IndexedDB was opened");
    });
    vi.stubGlobal("indexedDB", { open });
    cache.keepOfflineCacheInTab();
    const persister = cache.createCachePersister();
    await persister.persistClient({
      timestamp: 1,
      buster: cache.CACHE_VERSION,
      clientState: { mutations: [], queries: [] },
    });
    await expect(persister.restoreClient()).resolves.toBeUndefined();
    expect(open).not.toHaveBeenCalled();
  });
});
