// offline-cache.ts: the query cache kept in IndexedDB (SPEC Section 4.5), so the app and the display start and stay
// usable without the server.

// The cache belongs to one principal, a signed-in person or a paired display: it is cleared on sign-out, pairing, and
// revocation, on sign-in unless it is the same person's, and whenever the principal turns out to be someone else, so a
// shared computer never shows the last person's data (docs/decisions/190-offline-data.md, 219-offline-retries.md).
"use client";

import { createAsyncStoragePersister } from "@tanstack/query-async-storage-persister";
import { hashKey, type Query, type QueryClient, type QueryKey } from "@tanstack/react-query";
import type { PersistedClient, Persister } from "@tanstack/react-query-persist-client";
import { Temporal, nowInstant } from "@app/shared";
import { createStore, del, get, set, type UseStore } from "idb-keyval";
import { clearKeptMedia } from "./kept-media";

/**
 * Bumped when what a cached read holds changes in a way its readers need, such as a field a screen reads without a
 * fallback (#787). A cache from another version restores without its queries, so each screen refetches once, but with
 * its queued writes, which are sent as they were made ({@link restoreForVersion}). Not the build: a deploy that changes
 * no shape mustn't empty a display's cache, since it may reload for the new build just before the network goes.
 *
 * "2" (#794): every cache from before it, kept through M4 to M7's new fields, refetches once.
 * "3" (#938): a library photo's `kind`, `clipUrl`, and `durationMs`, which the photo screens read for clips.
 * "4" (#1052): a habit's `recent` logs, which the Chores screen reads for a day before today.
 * "5" (#1804): a recipe's `rating` as the household's average, count, and the reader's own, in place of one number.
 * "6" (#1798): a dashboard's `scale` and its cards' places, and the household's `dashboardScale`, which Home reads.
 * "7" (#1820): a budget category's `inCharts`, which the charts read to leave a category out.
 * "8" (#1828): a transaction's `parts`, a bill's total by category, which the budget's screens read.
 * "9" (#1843): a recipe's `ratingSummary`, the household's average, count, and the reader's own, which the recipe
 *   screens read, `rating` going back to one number for older bundles.
 */
export const CACHE_VERSION = "9";

/**
 * How long a persisted cache's queries are used: the display's window looks a week back (DSP-8), and a weekend offline
 * fits. Its queued writes are kept past it ({@link restoreForAge}).
 */
export const CACHE_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

/** Where the cache's owner is remembered, so a cache restored before the server answers can be checked against it. */
const OWNER_KEY = "lantern.cacheOwner";

/** The owner this tab claimed, for when localStorage throws (some private modes): then only this tab's word counts. */
let claimedOwner: string | null = null;

/** Whether the cache is this tab's alone ({@link keepOfflineCacheInTab}): set once, for the page's life. */
let inTab = false;

/**
 * The owner recorded while someone signs in, before the server has said who: queued writes in every tab wait until it
 * is replaced, so none goes out under the new session while the cache still names the last person.
 */
export const SIGNING_IN = "signing-in";

/** The IndexedDB database and store; one key holds the whole cache. */
const DATABASE = "lantern";
const STORE = "query-cache";
const CACHE_KEY = "queries";

let opened: UseStore | undefined;

/**
 * The IndexedDB store, opened on first use and kept: idb-keyval's own default store is shared by everything on the
 * origin, so Lantern keeps one of its own.
 *
 * NOTE: one store for the page's life. `createStore` opens a new database connection each time it is called, and
 * calling it per save leaked one connection for every change a display heard, about 12 MiB an hour (#205).
 *
 * @returns The store.
 */
function store(): UseStore {
  opened ??= createStore(DATABASE, STORE);
  return opened;
}

// JSON can't carry Temporal values: `toJSON` would turn each Instant and PlainDate into text, and the screens call
// their methods. So they are tagged on the way out and rebuilt on the way in.
const TEMPORAL_TYPES = [
  "Instant",
  "PlainDate",
  "PlainTime",
  "PlainDateTime",
  "ZonedDateTime",
] as const;
const TAG = "$temporal";

/**
 * Serialises a cache, keeping Temporal values. A queued write whose request was in flight is saved as paused, so a
 * reload resumes it: TanStack resumes only paused writes, and its Idempotency-Key makes a second send of one the
 * server already had a replay, not a second write.
 *
 * @param client - The dehydrated cache.
 * @returns JSON text.
 */
export function serializeCache(client: PersistedClient): string {
  return JSON.stringify(
    pauseInFlight(client),
    function replace(this: Record<string, unknown>, key, value: unknown) {
      // The replacer sees the value after `toJSON`; the holder still has the original.
      const raw = this[key];
      for (const type of TEMPORAL_TYPES) {
        if (raw instanceof Temporal[type]) return { [TAG]: type, value: raw.toString() };
      }
      return value;
    },
  );
}

/**
 * The cache with every pending mutation marked paused.
 *
 * @param client - The dehydrated cache.
 * @returns A copy, or the cache itself when nothing is in flight.
 */
function pauseInFlight(client: PersistedClient): PersistedClient {
  const { mutations } = client.clientState;
  if (
    !mutations.some((mutation) => mutation.state.status === "pending" && !mutation.state.isPaused)
  ) {
    return client;
  }
  return {
    ...client,
    clientState: {
      ...client.clientState,
      mutations: mutations.map((mutation) =>
        mutation.state.status === "pending"
          ? { ...mutation, state: { ...mutation.state, isPaused: true } }
          : mutation,
      ),
    },
  };
}

/**
 * Reads a serialised cache back.
 *
 * @param text - What {@link serializeCache} wrote.
 * @returns The cache, with its Temporal values rebuilt.
 */
export function deserializeCache(text: string): PersistedClient {
  return JSON.parse(text, (_key, value: unknown) => {
    if (typeof value !== "object" || value === null || !(TAG in value)) return value;
    const tagged = value as { [TAG]: unknown; value: unknown };
    const type = TEMPORAL_TYPES.find((name) => name === tagged[TAG]);
    // Only what serializeCache tagged: an object that merely has the key is data, and stays as it is.
    if (type === undefined || typeof tagged.value !== "string") return value;
    return Temporal[type].from(tagged.value);
  }) as PersistedClient;
}

/**
 * A persisted cache as this version restores it. One from another version keeps its queued writes and loses its
 * queries, whose data may lack what this build's screens read, and then counts as this version's; TanStack's own check
 * of the version would otherwise throw the writes away with the rest (#794). One of this version is as it was.
 *
 * @param client - The cache as stored.
 * @param version - This build's {@link CACHE_VERSION}.
 * @returns The cache to restore.
 */
export function restoreForVersion(client: PersistedClient, version: string): PersistedClient {
  if (client.buster === version) return client;
  return { ...client, buster: version, clientState: { ...client.clientState, queries: [] } };
}

/**
 * A persisted cache as it restores at a given time. One older than {@link CACHE_MAX_AGE_MS} keeps its queued writes
 * and loses its queries, which are too old to show, and counts as saved now: TanStack's own check of the age would
 * otherwise throw the whole cache away, writes and all, without a word, so a change made offline before a long trip
 * would never reach the server. The server keeps Idempotency-Keys only a week, so a write whose first send reached it
 * before the trip runs again; but the writes that create carry the id the browser minted, and most others set a state,
 * so running again changes nothing.
 *
 * @param client - The cache as stored.
 * @param now - The time, in epoch milliseconds.
 * @returns The cache to restore.
 */
export function restoreForAge(client: PersistedClient, now: number): PersistedClient {
  // TanStack treats a missing timestamp as expired too.
  if (client.timestamp > 0 && now - client.timestamp <= CACHE_MAX_AGE_MS) return client;
  return { ...client, timestamp: now, clientState: { ...client.clientState, queries: [] } };
}

/**
 * The persister for `PersistQueryClientProvider`: the whole cache under one IndexedDB key, written at most once a
 * second, and restored through {@link restoreForVersion} and {@link restoreForAge}.
 *
 * @returns The persister; it does nothing where IndexedDB doesn't exist (server rendering, some private modes).
 */
export function createCachePersister(): Persister {
  // A tab's own cache isn't kept: IndexedDB is the origin's, so another tab would restore it (keepOfflineCacheInTab).
  const available = typeof indexedDB !== "undefined" && !inTab;
  const persister = createAsyncStoragePersister({
    storage: available
      ? {
          getItem: (key) => get<string>(key, store()).then((value) => value ?? null),
          setItem: (key, value: string) => set(key, value, store()),
          removeItem: (key) => del(key, store()),
        }
      : null,
    key: CACHE_KEY,
    throttleTime: 1000,
    serialize: serializeCache,
    deserialize: deserializeCache,
  });
  return {
    ...persister,
    restoreClient: async () => {
      const client = await persister.restoreClient();
      return client === undefined
        ? undefined
        : restoreForAge(restoreForVersion(client, CACHE_VERSION), nowInstant().epochMilliseconds);
    },
  };
}

/**
 * How many writes the persisted cache still holds, for a page outside the app's query client: /login's sign-out asks
 * first while changes wait, as the app's does.
 *
 * @returns The count; zero when nothing is kept or it can't be read.
 */
export async function countPersistedWrites(): Promise<number> {
  try {
    const client = await createCachePersister().restoreClient();
    return client?.clientState.mutations.length ?? 0;
  } catch {
    return 0;
  }
}

/**
 * Whether a query belongs in the persisted cache: any that holds an answer from the server, including one whose
 * latest refetch failed. Offline, every refetch fails, and keeping only the successful ones would empty the cache at
 * the first save after a reload, so a second reload would show nothing.
 *
 * @param query - The query.
 * @returns True to persist it.
 */
export function shouldPersistQuery(query: Query): boolean {
  return query.state.data !== undefined;
}

/**
 * Makes the cache this tab's alone, for the browser demo, whose server lives in the page: every load is a new demo
 * with a new login, so a cache another tab or an earlier load left is never this one's. Its owner is then kept in
 * memory, not in localStorage, which every tab on the origin shares: a second tab's claim would otherwise change the
 * owner under the first, whose queued writes would then fail the owner check in `sendQueued` and be dropped without a
 * word (#1387). Nothing is persisted either, so no tab restores another's cache. Call it before the shell mounts.
 *
 * Side effects: sets this module's mode for the page's life.
 */
export function keepOfflineCacheInTab(): void {
  inTab = true;
}

/**
 * Who the persisted cache belongs to. It is shared by every tab on the origin, so a sign-in in another tab shows here.
 *
 * @returns `user:<id>` or `device:<id>`, or null before anyone has used it; without storage, or once the cache is this
 *   tab's alone ({@link keepOfflineCacheInTab}), the owner this tab claimed.
 */
export function readCacheOwner(): string | null {
  if (inTab) return claimedOwner;
  try {
    return window.localStorage.getItem(OWNER_KEY);
  } catch {
    return claimedOwner;
  }
}

/**
 * Whether the cache left on this browser may be kept when someone signs in: only when it is already theirs, as when
 * their session ran out and they sign in again, so the writes they queued are still sent. Anyone else's cache, or one
 * with no owner, is thrown away.
 *
 * @param owner - The cache's owner, from {@link readCacheOwner}.
 * @param userId - Who just signed in.
 * @returns True to keep it.
 */
export function keepCacheOnSignIn(owner: string | null, userId: string): boolean {
  return owner === `user:${userId}`;
}

/**
 * Whether a browser showing the pairing screen still holds what it kept as a paired display, and must erase it. A
 * display revoked while it was off never hears of it, and finds out from a 401 when it next starts. Someone signed in
 * who opens `/display` in an unpaired browser gets the same 401, and their cache and queued writes must stay.
 *
 * @param owner - The cache's owner, from {@link readCacheOwner}.
 * @returns True to clear it.
 */
export function keptByUnpairedDisplay(owner: string | null): boolean {
  return owner?.startsWith("device:") ?? false;
}

/**
 * Records the cache's owner, or forgets it. Side effects: writes localStorage (unless the cache is this tab's alone,
 * {@link keepOfflineCacheInTab}) and this tab's claim.
 *
 * @param owner - `user:<id>`, `device:<id>`, {@link SIGNING_IN}, or null to forget.
 */
export function setCacheOwner(owner: string | null): void {
  claimedOwner = owner;
  if (inTab) return;
  try {
    if (owner === null) window.localStorage.removeItem(OWNER_KEY);
    else window.localStorage.setItem(OWNER_KEY, owner);
  } catch {
    // No storage: this tab's claim is all there is.
  }
}

/**
 * Throws away the persisted cache and forgets its owner. Side effects: deletes the IndexedDB key, the localStorage
 * entry (unless the cache is this tab's alone, {@link keepOfflineCacheInTab}), and every photo and clip kept.
 *
 * @returns Resolves when they're gone; never rejects.
 */
export async function clearOfflineCache(): Promise<void> {
  setCacheOwner(null);
  // The service worker's photos too: Cache Storage belongs to the origin, so the next person would see them.
  await clearKeptMedia();
  if (typeof indexedDB === "undefined") return;
  await del(CACHE_KEY, store()).catch(() => undefined);
}

/**
 * Makes a principal the cache's owner. When someone else owned it, their cache is thrown away first, in IndexedDB and
 * in memory, so nothing of theirs is shown or kept.
 *
 * @param owner - `user:<id>` or `device:<id>`.
 * @param clearMemory - Empties the in-memory query cache, which then refetches: {@link forgetLastOwner}.
 * @returns Resolves once the owner is recorded.
 */
export async function claimOfflineCache(owner: string, clearMemory: () => void): Promise<void> {
  const current = readCacheOwner();
  if (current === owner) {
    claimedOwner = owner;
    return;
  }
  if (current !== null) {
    await clearOfflineCache();
    clearMemory();
  }
  setCacheOwner(owner);
}

/**
 * Empties the in-memory cache of what the last owner left, for {@link claimOfflineCache}'s `clearMemory`: their queued
 * writes go, and every query but the new owner's own record goes back to its initial state, the screens showing now
 * refetching it.
 *
 * NOTE: not `client.clear()`. That removes each query from the cache and silently cancels its fetch, but a screen
 * whose first read was still in flight keeps watching the removed query, which then stays pending: the screen showed
 * Loading until the person went elsewhere and back, since neither a re-render nor an invalidation reaches a query
 * the cache no longer holds (TanStack Query 5.104, #1387). Resetting keeps each query in the cache, so the screens'
 * observers see the refetch through.
 *
 * The kept record is already the new owner's, since the claim's owner is read from it. Reset, it would go back to
 * pending with no data: the shell that renders only once it has one (`SignedInApp`, the display's `Display`) would
 * unmount every screen, the change stream, and any form half filled in, and a failed refetch would show the app as
 * unavailable, or a paired display its pairing screen. Only that exact key is kept, so `["me", "onboarding"]`, the
 * last person's, still goes.
 *
 * @param client - The app's or the display's query client.
 * @param keep - The new owner's own record: `queryKeys.me` in the app, `queryKeys.devices.current` on a display.
 * Side effects: drops every mutation, resets every other query, and refetches the active ones.
 */
export function forgetLastOwner(client: QueryClient, keep: QueryKey): void {
  client.getMutationCache().clear();
  const kept = hashKey(keep);
  // It never rejects: a refetch that fails shows on the screen that asked, as any read's does.
  void client.resetQueries({ predicate: (query) => hashKey(query.queryKey) !== kept });
}
