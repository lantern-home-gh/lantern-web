// kept-media.test.ts: what a display keeps: what goes to make room, what is never kept, a full disk, erasing while a
// picture is on its way, and readying what was kept before the ledger.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  CLIP_SHARE,
  MAX_KEPT_BYTES,
  MEDIA_CACHE,
  SHOWN_DELAY_MS,
  canKeepMedia,
  clearKeptMedia,
  forgetMedia,
  keepMedia,
  markShown,
  mediaEpoch,
  prepareKeptMedia,
  storeMedia,
  victimsFor,
  type KeptFile,
} from "./kept-media";
import { clearOfflineCache } from "./offline-cache";

// The ledger in memory: idb-keyval's calls over a map, since there's no IndexedDB here.
const ledger = vi.hoisted(() => new Map<string, unknown>());
vi.mock("idb-keyval", () => {
  const setMany = (rows: [string, unknown][]) => {
    for (const [key, value] of rows) ledger.set(key, value);
    return Promise.resolve();
  };
  const delMany = (keys: string[]) => {
    for (const key of keys) ledger.delete(key);
    return Promise.resolve();
  };
  return {
    createStore: () => undefined,
    entries: () => Promise.resolve([...ledger]),
    get: (key: string) => Promise.resolve(ledger.get(key)),
    getMany: (keys: string[]) => Promise.resolve(keys.map((key) => ledger.get(key))),
    set: (key: string, value: unknown) => setMany([[key, value]]),
    setMany,
    update: (key: string, change: (old: unknown) => unknown) =>
      setMany([[key, change(ledger.get(key))]]),
    del: (key: string) => delMany([key]),
    delMany,
  };
});

// The fake timers' clock: Bun's own Temporal, which CI runs on, reads the real one whatever they say.
vi.mock("@app/shared", async (importOriginal) => {
  const shared = await importOriginal<typeof import("@app/shared")>();
  const nowInstant = () => shared.Temporal.Instant.fromEpochMilliseconds(Date.now());
  return { ...shared, nowInstant };
});

const MIB = 1024 ** 2;
const still = (name: string) => `/api/v1/media/${name}.display.webp`;
const clip = (name: string) => `/api/v1/media/${name}.clip.mp4`;

// A picture's answer, of a given size.
function picture(bytes: number, init: ResponseInit = {}): Response {
  return new Response(new Uint8Array(bytes), {
    headers: { "content-type": "image/webp", vary: "rsc" },
    ...init,
  });
}

// Cache Storage in memory; `refuse` throws a full disk's error that many times.
function fakeCaches() {
  const files = new Map<string, Response>();
  const state = { files, refuse: 0, deleted: [] as string[] };
  const path = (key: string | Request) =>
    typeof key === "string" ? key : new URL(key.url).pathname;
  vi.stubGlobal("caches", {
    open: () =>
      Promise.resolve({
        match: (key: string) => Promise.resolve(files.get(path(key))?.clone()),
        put: (key: string, response: Response) => {
          if (state.refuse > 0) {
            state.refuse -= 1;
            return Promise.reject(new DOMException("full", "QuotaExceededError"));
          }
          files.set(path(key), response);
          return Promise.resolve();
        },
        delete: (key: string) => Promise.resolve(files.delete(path(key))),
        keys: () =>
          Promise.resolve(
            [...files.keys()].map((key) => new Request(`https://lantern.test${key}`)),
          ),
      }),
    delete: (name: string) => {
      state.deleted.push(name);
      files.clear();
      return Promise.resolve(true);
    },
  });
  return state;
}

// What the ledger says is kept, oldest first.
const keptPaths = () =>
  [...ledger]
    .filter(([key]) => key !== "epoch")
    .sort(([, a], [, b]) => (a as KeptFile).at - (b as KeptFile).at)
    .map(([key]) => key);

let store: ReturnType<typeof fakeCaches>;
let storage: Record<"estimate" | "persisted" | "persist", ReturnType<typeof vi.fn>>;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
  ledger.clear();
  store = fakeCaches();
  storage = {
    estimate: vi.fn(() => Promise.resolve({ quota: 100 * MAX_KEPT_BYTES })),
    persisted: vi.fn(() => Promise.resolve(false)),
    persist: vi.fn(() => Promise.resolve(true)),
  };
  vi.stubGlobal("indexedDB", {});
  vi.stubGlobal("navigator", { storage, serviceWorker: { controller: {} } });
});
afterEach(async () => {
  // The module holds on to a write it put off, which would otherwise wait for good on this test's clock.
  await vi.runAllTimersAsync();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("victimsFor", () => {
  const files = new Map<string, KeptFile>([
    [still("c"), { bytes: 30, at: 3 }],
    [still("b"), { bytes: 30, at: 0 }],
    [still("a"), { bytes: 30, at: 0 }],
    [clip("d"), { bytes: 10, at: 9 }],
  ]);

  it("DSP-8: takes the least recently shown first, and no more than it needs", () => {
    expect(victimsFor(files, { path: still("e"), bytes: 20 }, 120)).toEqual([]);
    expect(victimsFor(files, { path: still("e"), bytes: 21 }, 120)).toEqual([still("a")]);
    expect(victimsFor(files, { path: still("e"), bytes: 60 }, 120)).toEqual([
      still("a"),
      still("b"),
    ]);
  });

  it("passes over what's about to be shown, and gives up with nothing gone when the rest isn't enough", () => {
    const spare = new Set([still("a")]);
    expect(victimsFor(files, { path: still("e"), bytes: 21 }, 120, spare)).toEqual([still("b")]);
    expect(victimsFor(files, { path: still("e"), bytes: 100 }, 120, spare)).toBeNull();
    expect(victimsFor(files, { path: still("e"), bytes: 121 }, 120)).toBeNull();
  });

  it("doesn't count the copy it replaces", () => {
    expect(victimsFor(files, { path: still("c"), bytes: 50 }, 120)).toEqual([]);
  });

  // A clip may be 100 MB: ten of them would otherwise leave no room for photos.
  it("holds clips to their share, pushing out older clips before any photo", () => {
    const share = 100 * CLIP_SHARE;
    const some = new Map<string, KeptFile>([
      [still("a"), { bytes: 10, at: 1 }],
      [clip("b"), { bytes: 30, at: 2 }],
    ]);
    expect(victimsFor(some, { path: clip("c"), bytes: 20 }, 100)).toEqual([clip("b")]);
    expect(victimsFor(some, { path: clip("c"), bytes: share + 1 }, 100)).toBeNull();
    expect(victimsFor(some, { path: still("c"), bytes: share + 1 }, 100)).toEqual([]);
  });
});

describe("storeMedia", () => {
  it("DSP-8: keeps a picture with its measured size, and without the headers that no longer hold", async () => {
    const answer = picture(500, {
      headers: { "content-type": "image/webp", vary: "rsc", "x-content-type-options": "nosniff" },
    });
    await expect(storeMedia(still("a"), answer, 0)).resolves.toBe("kept");
    expect(ledger.get(still("a"))).toMatchObject({ bytes: 500 });
    const kept = store.files.get(still("a"));
    expect(kept?.headers.get("vary")).toBeNull();
    expect(kept?.headers.get("x-content-type-options")).toBe("nosniff");
    expect((await kept?.blob())?.size).toBe(500);
  });

  it("makes room within half of what the browser allows the site", async () => {
    storage.estimate.mockResolvedValue({ quota: 2 * MIB });
    for (const name of ["a", "b"]) {
      await storeMedia(still(name), picture(0.4 * MIB), 0);
      vi.advanceTimersByTime(1000);
    }
    // Shown since, so the other one is the older.
    void markShown([still("a")]);
    await expect(storeMedia(still("c"), picture(0.4 * MIB), 0)).resolves.toBe("kept");
    expect([...store.files.keys()]).toEqual([still("a"), still("c")]);
    expect(keptPaths().sort()).toEqual([still("a"), still("c")]);
    await expect(storeMedia(still("d"), picture(1.1 * MIB), 0)).resolves.toBe("no-room");
    expect([...store.files.keys()]).toEqual([still("a"), still("c")]);
  });

  it("never keeps part of a picture, a refusal, or a page sent in its place, and lets go of each", async () => {
    const answers = [
      picture(5, { status: 206 }),
      picture(5, { status: 502 }),
      picture(5, { headers: { "content-type": "text/html" } }),
    ];
    for (const answer of answers) {
      await expect(storeMedia(still("a"), answer, 0)).resolves.toBe("failed");
      // Cancelled: an unread copy of what the screen reads would collect in memory.
      expect((await answer.body?.getReader().read())?.done).toBe(true);
    }
    const cut = new Response(
      new ReadableStream({
        start(controller) {
          controller.enqueue(new Uint8Array(3));
          controller.error(new Error("cut off"));
        },
      }),
      { headers: { "content-type": "image/webp" } },
    );
    await expect(storeMedia(still("a"), cut, 0)).resolves.toBe("failed");
    expect(store.files.size).toBe(0);
    expect(keptPaths()).toEqual([]);
  });

  // The worker keeps a copy of what the screen reads, and cancelling one copy waits for the other to end. Waiting for
  // that would hold the worker's event open for as long as a clip is paused.
  it("lets go of a copy at once while the screen still reads its own", async () => {
    const shownOnScreen = new Response(new ReadableStream(), { status: 206 });
    await expect(storeMedia(clip("a"), shownOnScreen.clone(), 0)).resolves.toBe("failed");
  });

  // A small disk fills before the browser's estimate says so, which must never stop the slideshow.
  it("makes more room when the disk is full, tries once more, and then goes without", async () => {
    for (const name of ["a", "b", "c", "d"]) {
      await storeMedia(still(name), picture(1000), 0);
      vi.advanceTimersByTime(1000);
    }
    store.refuse = 1;
    await expect(storeMedia(still("e"), picture(1000), 0)).resolves.toBe("kept");
    // One for the picture's own size, and another for the tenth left free.
    expect([...store.files.keys()]).toEqual([still("c"), still("d"), still("e")]);
    store.refuse = 2;
    await expect(storeMedia(still("f"), picture(1000), 0)).resolves.toBe("no-room");
    expect(keptPaths()).toEqual([...store.files.keys()]);
  });
});

describe("keepMedia", () => {
  it("fetches a picture once, past the service worker and the browser's own cache", async () => {
    const fetcher = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(() =>
      Promise.resolve(picture(10)),
    );
    vi.stubGlobal("fetch", fetcher);
    await expect(keepMedia(still("a"))).resolves.toEqual({ outcome: "kept" });
    await expect(keepMedia(still("a"))).resolves.toEqual({ outcome: "kept" });
    expect(fetcher).toHaveBeenCalledOnce();
    expect(fetcher.mock.calls[0]?.[1].cache).toBe("no-store");
  });

  it("says what the server answered, and nothing when it can't be reached", async () => {
    vi.stubGlobal("fetch", () => Promise.resolve(picture(10, { status: 502 })));
    await expect(keepMedia(still("a"))).resolves.toEqual({ outcome: "failed", status: 502 });
    vi.stubGlobal("fetch", () => Promise.reject(new TypeError("offline")));
    await expect(keepMedia(still("a"))).resolves.toEqual({ outcome: "failed" });
  });

  it("does nothing without a service worker to answer from the store, or over plain HTTP", async () => {
    const fetcher = vi.fn();
    vi.stubGlobal("fetch", fetcher);
    vi.stubGlobal("navigator", { storage, serviceWorker: { controller: null } });
    expect(canKeepMedia()).toBe(false);
    await expect(keepMedia(still("a"))).resolves.toEqual({ outcome: "stopped" });
    vi.stubGlobal("caches", undefined);
    vi.stubGlobal("navigator", {});
    expect(canKeepMedia()).toBe(false);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("stops when its caller says so", async () => {
    vi.stubGlobal("fetch", untilAborted);
    const caller = new AbortController();
    const kept = keepMedia(still("a"), { signal: caller.signal });
    await vi.waitFor(() => {
      expect(waiting).toBe(true);
    });
    caller.abort();
    await expect(kept).resolves.toEqual({ outcome: "stopped" });
  });
});

// Whether `untilAborted` has been asked.
let waiting = false;
// A server that never answers; the request ends only when it's stopped.
function untilAborted(_url: string, init: RequestInit): Promise<Response> {
  waiting = true;
  return new Promise((_resolve, reject) => {
    init.signal?.addEventListener("abort", () => {
      waiting = false;
      reject(new DOMException("stopped", "AbortError"));
    });
  });
}

describe("markShown", () => {
  it("writes the times together, later, and only for what's kept", async () => {
    await storeMedia(still("a"), picture(10), 0);
    const before = ledger.get(still("a")) as KeptFile;
    vi.advanceTimersByTime(5000);
    const written = markShown([still("a"), still("gone")]);
    expect(ledger.get(still("a"))).toEqual(before);
    await vi.advanceTimersByTimeAsync(SHOWN_DELAY_MS);
    await written;
    expect(ledger.get(still("a"))).toEqual({ bytes: 10, at: before.at + 5000 });
    expect(keptPaths()).toEqual([still("a")]);
  });
});

describe("forgetMedia", () => {
  it("drops a kept copy and its row, and says whether there was one", async () => {
    await storeMedia(still("a"), picture(10), 0);
    await storeMedia(still("b"), picture(10), 0);
    await expect(forgetMedia([still("a")])).resolves.toBe(true);
    await expect(forgetMedia([still("a")])).resolves.toBe(false);
    expect([...store.files.keys()]).toEqual([still("b")]);
    expect(keptPaths()).toEqual([still("b")]);
  });

  it("says no where nothing can be kept", async () => {
    vi.stubGlobal("caches", undefined);
    await expect(forgetMedia([still("a")])).resolves.toBe(false);
  });
});

describe("erasing everything", () => {
  it("DSP-8: clearing the offline cache takes every picture and its row", async () => {
    await storeMedia(still("a"), picture(10), 0);
    await clearOfflineCache();
    expect(store.deleted).toEqual([MEDIA_CACHE]);
    expect(keptPaths()).toEqual([]);
  });

  it("stops a download under way", async () => {
    vi.stubGlobal("fetch", untilAborted);
    const kept = keepMedia(clip("a"));
    await vi.waitFor(() => {
      expect(waiting).toBe(true);
    });
    await clearKeptMedia();
    await expect(kept).resolves.toEqual({ outcome: "stopped" });
    expect(store.files.size).toBe(0);
  });

  // The worker can't be stopped from the page: a picture it had asked for before the display was unpaired would be put
  // back after the erasure, and stay for whoever pairs it next.
  it("SECURITY: a picture asked for before and written after leaves nothing", async () => {
    const epoch = await mediaEpoch();
    await clearKeptMedia();
    await expect(storeMedia(still("a"), picture(10), epoch)).resolves.toBe("stopped");
    expect(store.files.size).toBe(0);
    expect(keptPaths()).toEqual([]);
    await expect(storeMedia(still("b"), picture(10), await mediaEpoch())).resolves.toBe("kept");
  });
});

describe("prepareKeptMedia", () => {
  it("counts what was kept before the ledger as the first to go, and drops rows without files", async () => {
    store.files.set(still("old"), picture(70));
    await storeMedia(still("new"), picture(10), 0);
    ledger.set(still("gone"), { bytes: 5, at: 1 });
    await prepareKeptMedia();
    expect(keptPaths()).toEqual([still("old"), still("new")]);
    expect(ledger.get(still("old"))).toEqual({ bytes: 70, at: 0 });
  });

  it("asks for lasting storage once, and carries on without it", async () => {
    storage.persisted.mockResolvedValue(true);
    await prepareKeptMedia();
    expect(storage.persist).not.toHaveBeenCalled();
    storage.persisted.mockResolvedValue(false);
    storage.persist.mockRejectedValue(new Error("denied"));
    store.files.set(still("old"), picture(70));
    await prepareKeptMedia();
    expect(storage.persist).toHaveBeenCalledOnce();
    expect(keptPaths()).toEqual([still("old")]);
  });

  // Firefox asks the person, and its answer waits for them: on a wall, maybe for good.
  it("counts what's kept while the browser's question is still open", async () => {
    storage.persist.mockReturnValue(new Promise<boolean>(vi.fn()));
    store.files.set(still("old"), picture(70));
    await prepareKeptMedia();
    expect(keptPaths()).toEqual([still("old")]);
  });
});
