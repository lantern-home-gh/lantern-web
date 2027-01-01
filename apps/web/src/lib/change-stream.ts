// change-stream.ts: the client end of /api/v1/stream (SPEC Section 4.4).

// A `changed` message refreshes the queries of the entities it names; a `reset` message, or any `hello`, refreshes
// everything, since notices may have been missed before the stream was listening. Those refreshes, and the ones a write
// asks for once the server has it, wait a moment in one batch, so a write and its notices refetch each query once
// (`requestRefresh`). Lantern reconnects on its own backoff rather than EventSource's fixed retry, and the `hello` each
// stream opens with names the server's build, so a page from an older build can reload.

"use client";

import {
  partialMatchKey,
  useQueryClient,
  type QueryClient,
  type QueryFilters,
  type QueryKey,
} from "@tanstack/react-query";
import {
  STREAM_EVENTS,
  apiEndpoint,
  readChangeNotice,
  streamHelloSchema,
  type ChangeEntity,
  type ChangeNotice,
  type StreamHello,
} from "@app/shared";
import { useEffect, useRef } from "react";
import { openFetchEventSource, type EventStream } from "./fetch-event-source";
import { retryFailedImages } from "./image-retry";
import { queryKeys } from "./query-keys";

/** Where the stream lives, relative to the page's origin. */
export const STREAM_PATH = "/api/v1/stream";

/**
 * Where the stream is, and what to send with it: the page's own origin on the web, or the app's server and token.
 *
 * @returns The address and the headers.
 */
function streamRequest(): { url: string; headers: Record<string, string> } {
  const endpoint = apiEndpoint();
  return endpoint === null
    ? { url: STREAM_PATH, headers: {} }
    : {
        url: `${endpoint.baseUrl}${STREAM_PATH}`,
        headers: { Authorization: `Bearer ${endpoint.token()}` },
      };
}

/** The first wait before reconnecting, doubled for each failed attempt up to {@link RECONNECT_MAX_MS}. */
export const RECONNECT_MIN_MS = 1000;
export const RECONNECT_MAX_MS = 60_000;

/** How long a stream must stay open before a drop starts the backoff from the beginning again. */
export const STABLE_MS = 30_000;

/** How long the probe after a failed stream waits for the server's answer. */
const PROBE_TIMEOUT_MS = 10_000;

/**
 * Whether the stream reaches the server, for the offline badge (DSP-8): `connecting` until the first answer, `open`
 * from a `hello`, `down` after two failed attempts in a row, so a single blip doesn't flash the badge, and `refused`
 * while the server answers but turns this screen away (its session or pairing is gone), which is online.
 */
export type StreamState = "connecting" | "open" | "down" | "refused";

let streamState: StreamState = "connecting";
const streamListeners = new Set<() => void>();

/**
 * Sets the stream's state and tells whoever is listening.
 *
 * @param next - The new state.
 */
function setStreamState(next: StreamState): void {
  if (next === streamState) return;
  streamState = next;
  for (const listener of streamListeners) listener();
}

/**
 * The stream's state, for `useSyncExternalStore`.
 *
 * @returns The state now.
 */
export function getStreamState(): StreamState {
  return streamState;
}

/**
 * Listens for the stream's state, for `useSyncExternalStore`.
 *
 * @param listener - Called on every change.
 * @returns Stops listening.
 */
export function subscribeStreamState(listener: () => void): () => void {
  streamListeners.add(listener);
  return () => {
    streamListeners.delete(listener);
  };
}

/**
 * How long to wait before a reconnect attempt: exponential from a second, capped at a minute, with "equal jitter"
 * (half the wait fixed, half random), so displays that lost the same server don't all come back in the same instant.
 *
 * @param attempt - Failed attempts since the stream was last stable, from 0.
 * @param random - A number in [0, 1); `Math.random` by default, fixed in tests.
 * @returns Milliseconds.
 */
export function reconnectDelay(attempt: number, random: () => number = Math.random): number {
  const ceiling = Math.min(RECONNECT_MAX_MS, RECONNECT_MIN_MS * 2 ** attempt);
  return ceiling / 2 + random() * (ceiling / 2);
}

/**
 * Refreshes the queries a filter names, so each shows an answer read after every change announced so far.
 *
 * NOTE: invalidation alone loses a change that arrives during a query's first fetch. TanStack Query restarts an
 * invalidated fetch only when the query already has data to show; a first fetch is left to finish, and its answer,
 * read before the change, clears the invalidation (#480). Such a query is fetched once more after that answer is in.
 * It isn't cancelled and restarted: until a restart answered, the query had nothing to show, and a connection lost
 * meanwhile left it empty, with nowhere for a queued write to show (#489).
 *
 * @param client - The query client.
 * @param filters - The queries; every one when absent.
 * @returns Resolves when the active ones have refetched, and the first fetches have been fetched again.
 */
export async function refreshQueries(
  client: QueryClient,
  filters: QueryFilters = {},
): Promise<void> {
  const firstFetches = client.getQueryCache().findAll({
    ...filters,
    predicate: (query) =>
      query.state.data === undefined &&
      query.state.fetchStatus === "fetching" &&
      (filters.predicate?.(query) ?? true),
  });
  await client.invalidateQueries(filters);
  await Promise.all(
    firstFetches.map((query) => client.refetchQueries({ queryKey: query.queryKey, exact: true })),
  );
}

/**
 * Leaves out each key another key in the list covers, so a query both match is refetched once rather than restarted.
 *
 * @param keys - Key prefixes.
 * @returns The widest of them, each once.
 */
function widestKeys(keys: readonly QueryKey[]): QueryKey[] {
  let kept: QueryKey[] = [];
  for (const key of keys) {
    if (!kept.some((wider) => partialMatchKey(key, wider))) {
      kept = [...kept.filter((narrower) => !partialMatchKey(narrower, key)), key];
    }
  }
  return kept;
}

/**
 * Refreshes a batch's queries.
 *
 * @param client - The query client.
 * @param keys - The key prefixes, or `null` for every query.
 * @returns Resolves when they have refetched.
 */
async function refreshKeys(client: QueryClient, keys: readonly QueryKey[] | null): Promise<void> {
  if (keys === null) {
    await refreshQueries(client);
    return;
  }
  await Promise.all(widestKeys(keys).map((queryKey) => refreshQueries(client, { queryKey })));
}

/**
 * How long a refresh waits for others to join it before it starts. A write's own refresh, when its answer arrives, and
 * the notices its transaction published reach the page within a few milliseconds of each other, since both follow the
 * same commit; without the wait, each refetched the same queries again, a chore's check three times with its separate
 * `points` notice (#1402). Short enough that nobody sees a display catch up later.
 */
export const REFRESH_WINDOW_MS = 50;

/** The open batch of each query client, until its window is over. */
const batches = new WeakMap<QueryClient, RefreshBatch>();

/** The refreshes asked for since a batch opened, and the promise of their refetches. */
class RefreshBatch {
  /** The key prefixes asked for, or `null` once every query was. */
  keys: QueryKey[] | null = [];

  /** Resolves once the batch's refetches have. */
  readonly done: Promise<void>;

  /**
   * Opens a batch for a client, refreshed once the window is over.
   *
   * @param client - The query client.
   */
  constructor(client: QueryClient) {
    this.done = new Promise((resolve, reject) => {
      setTimeout(() => {
        // Closed before refreshing, so a request from now on opens a batch of its own and is fetched again after this
        // one: its change may have committed after these refetches started.
        batches.delete(client);
        refreshKeys(client, this.keys).then(resolve, reject);
      }, REFRESH_WINDOW_MS);
    });
  }
}

/**
 * Asks for the queries under some key prefixes to be refreshed (`refreshQueries`), together with every other refresh
 * asked for within {@link REFRESH_WINDOW_MS}: the change stream's notices and the writes' own refreshes all come here,
 * so each query is refetched once for a write and its notices.
 *
 * NOTE: the batch waits rather than refetching at the first request and dropping the ones that follow. A request that
 * arrives while a refetch is under way can't tell whether its change committed before that refetch read, so dropping
 * it could keep a stale answer for good. A request that joins a batch before its refetches start is always read by
 * them, and nothing is left out: the batch refreshes every key any request named.
 *
 * @param client - The query client.
 * @param keys - The key prefixes, such as `queryKeys.chores.all`; every query when absent.
 * @returns Resolves when the batch's queries have refetched (at once, for an empty list).
 *
 * Side effects: a timer, then the refetches of the active queries matched.
 */
export function requestRefresh(client: QueryClient, keys?: readonly QueryKey[]): Promise<void> {
  if (keys?.length === 0) return Promise.resolve();
  let batch = batches.get(client);
  if (batch === undefined) {
    batch = new RefreshBatch(client);
    batches.set(client, batch);
  }
  if (keys === undefined) batch.keys = null;
  else batch.keys?.push(...keys);
  return batch.done;
}

/**
 * Refreshes the queries a notice affects, in the batch (`requestRefresh`): every query whose key starts with one of its
 * entities; `me` for a member change, since the signed-in person's member row may be the one that changed, and the
 * events, countdowns, and chores, since birthdays, their countdowns, and a day of chores' columns come from the
 * members, so an edited birthday, name, or colour, or a deactivation, shows at once (MEM-3, CHR-3); the countdowns for an
 * event change, since a countdown to an event follows its next occurrence (CAL-10); the weather for a household change,
 * since turning weather off or moving the household changes what it answers at once (CAL-3); the lists for an item or
 * product change, since the board carries every list's items with their products' names and categories (LST-1, LST-10);
 * the meal plan for a recipe or slot change, since a week shows its recipes' titles and photos and only shown slots
 * (MEAL-1, MEAL-2); the recipes for an entry or slot change, since a recipe's last made and times made count the plan's
 * past days in shown slots (MEAL-3); the events for an entry, slot, or recipe change, since the Meals calendar shows
 * the plan's meals in shown slots, titled by their recipes (MEAL-5); the events for a list item or list change,
 * since the To-dos calendar shows the dated to-dos (LST-8); and the chores for a points, routine, or reward change,
 * since a day of chores carries each column's balance, routines, and savings goal (CHR-3, CHR-5, RWD-1, RWD-5); and
 * the budget's figures for a transaction's or member's change, since they add up its transactions and a viewer who
 * stops being an adult loses the view (BUD-1, BUD-6). Images that failed ask again on a photo or Immich notice, since
 * that's how a screen hears that Immich is back or a photo is there now (PHO-4).
 *
 * @param client - The query client.
 * @param notice - The notice.
 * @returns Resolves when the batch holding its refreshes has refetched the active queries.
 */
export function applyChangeNotice(client: QueryClient, notice: ChangeNotice): Promise<void> {
  const names = (...entities: ChangeEntity[]) =>
    entities.some((entity) => notice.entities.includes(entity));
  // A key named twice, here or by another refresh in the batch, is refetched once (`requestRefresh`).
  const keys: QueryKey[] = notice.entities.map((entity) => [entity]);
  // Member writes announce only `member` (decision 59: an edited birthday moves at once).
  if (names("member")) {
    keys.push(queryKeys.me, queryKeys.events.all, queryKeys.countdowns.all, queryKeys.chores.all);
    // A viewer made a child or deactivated loses a budget's view at once (BUD-1).
    keys.push(queryKeys.budget.all);
  }
  if (names("event")) keys.push(queryKeys.countdowns.all);
  if (names("household")) keys.push(queryKeys.weather.all);
  // Items show their product's name and category (LST-10), so a product's change refreshes the lists too.
  if (names("list_item", "product")) keys.push(queryKeys.lists.all);
  // A week's entries show their recipe's title and photo, and only shown slots: either changing refreshes the weeks.
  if (names("recipe", "meal_slot")) keys.push(queryKeys.mealPlan.all);
  // A recipe's history counts the plan's past days in shown slots (#343): either changing refreshes the recipes.
  if (names("meal_entry", "meal_slot")) keys.push(queryKeys.recipes.all);
  // The Meals calendar's occurrences are the plan's meals in shown slots, titled by their recipes (MEAL-5).
  if (names("meal_entry", "meal_slot", "recipe")) keys.push(queryKeys.events.all);
  // The To-dos calendar's occurrences are the unchecked, dated to-dos on live to-do lists (LST-8).
  if (names("list_item", "list")) keys.push(queryKeys.events.all);
  // A day of chores carries each column's balance, routines, and savings goal, so points moved by an adjustment, a
  // routine's change or run, and a reward's change or a goal's refresh it too.
  if (names("points", "routine", "reward")) keys.push(queryKeys.chores.all);
  // A month's and year's figures add up the budget's transactions (BUD-6).
  if (names("budget_entry")) keys.push(queryKeys.budget.all);
  if (names("immich", "photo")) retryFailedImages();
  return requestRefresh(client, keys);
}

/**
 * Asks why a stream failed: whether the server refused it because this screen's credential is gone. EventSource
 * reports a 401 as a bare error, like a dropped network, so the stream is requested once more with fetch, and the
 * request is cancelled as soon as the status is known.
 *
 * @param doFetch - For tests: the fetch to use.
 * @returns True when the server answered 401; false when it answered anything else, or couldn't be reached in time.
 *
 * Side effects: one request to the stream, cancelled once its status arrives.
 */
export async function refusedForCredentials(doFetch: typeof fetch = fetch): Promise<boolean> {
  const { url, headers } = streamRequest();
  const controller = new AbortController();
  const timer = setTimeout(() => {
    controller.abort();
  }, PROBE_TIMEOUT_MS);
  try {
    const response = await doFetch(url, {
      cache: "no-store",
      headers,
      credentials: apiEndpoint() === null ? "same-origin" : "omit",
      signal: controller.signal,
    });
    return response.status === 401;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
    // A stream that did open isn't wanted; EventSource reconnects on the backoff.
    controller.abort();
  }
}

/**
 * Holds the stream open while the component is mounted, and keeps the query cache fresh from it. A drop is retried
 * after {@link reconnectDelay}, and at once when the browser comes back online. A stream the server refuses with 401
 * makes the state `refused` rather than `down` and refreshes every query, so the screen learns it is signed out (the
 * app goes to /login, a display to its pairing code) instead of waiting offline forever.
 *
 * Side effects: an `EventSource` connection for the component's lifetime, a probe request after each failure, and an
 * `online` listener. Images that failed ask again once Lantern can be reached (`retryFailedImages`).
 *
 * @param options - Callbacks for what the stream reports.
 * @param options.onRevoked - Runs when the server says this display's credential is gone (DSP-1); the stream closes
 *   and isn't retried, since a reconnect would only be refused.
 * @param options.onBuild - Runs with the server's build each time a stream opens (DSP-9).
 */
export function useChangeStream(
  options: { onRevoked?: () => void; onBuild?: (build: string) => void } = {},
): void {
  const client = useQueryClient();
  // Refs, so new callbacks don't reopen the stream.
  const onRevoked = useRef(options.onRevoked);
  const onBuild = useRef(options.onBuild);
  useEffect(() => {
    onRevoked.current = options.onRevoked;
    onBuild.current = options.onBuild;
  });
  useEffect(() => {
    const endpoint = apiEndpoint();
    if (endpoint === null && typeof EventSource === "undefined") return undefined;
    let source: EventStream | null = null;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let stable: ReturnType<typeof setTimeout> | undefined;
    let attempt = 0;
    let stopped = false;
    // Whether the last failure was the server turning this screen away; until a probe says otherwise, failures don't
    // mark the stream down, so the state doesn't flap between offline and online on every retry.
    let refused = false;
    const connect = () => {
      retry = undefined;
      // In the mobile app the stream is the household's server's, with the app token, which EventSource can't send.
      const { url, headers } = streamRequest();
      const current: EventStream =
        endpoint === null ? new EventSource(url) : openFetchEventSource(url, headers);
      source = current;
      current.addEventListener(STREAM_EVENTS.hello, (event: MessageEvent<string>) => {
        // Anything may have changed before this stream was listening: while it was down, or, on the first, between a
        // screen's first fetches and the stream's start, when no notice could reach it (#480).
        void requestRefresh(client);
        retryFailedImages();
        refused = false;
        setStreamState("open");
        stable = setTimeout(() => {
          attempt = 0;
        }, STABLE_MS);
        const hello = parseHello(event.data);
        if (hello !== null) onBuild.current?.(hello.build);
      });
      current.addEventListener(STREAM_EVENTS.changed, (event: MessageEvent<string>) => {
        const notice = parseNotice(event.data);
        if (notice !== null) void applyChangeNotice(client, notice);
      });
      current.addEventListener(STREAM_EVENTS.reset, () => {
        void requestRefresh(client);
        retryFailedImages();
      });
      current.addEventListener(STREAM_EVENTS.revoked, () => {
        stopped = true;
        current.close();
        onRevoked.current?.();
      });
      current.addEventListener("error", () => {
        // EventSource would retry on its own fixed schedule; closing it hands the retry to the backoff.
        current.close();
        if (source === current) source = null;
        clearTimeout(stable);
        if (stopped || retry !== undefined) return;
        retry = setTimeout(connect, reconnectDelay(attempt));
        attempt += 1;
        if (!refused && attempt >= 2) setStreamState("down");
        void refusedForCredentials().then((answer) => {
          // A retry already under way makes the answer stale; that stream's own outcome decides.
          if (stopped || source !== null) return;
          if (answer && !refused) {
            // SECURITY: online again for the online manager, so the refetch reaches the server and its 401 signs the
            // screen out; writes queued meanwhile stay stamped with their owner and are never sent as someone else.
            refused = true;
            setStreamState("refused");
            void client.invalidateQueries();
          } else if (!answer) {
            refused = false;
            if (attempt >= 2) setStreamState("down");
          }
        });
      });
    };
    const online = () => {
      if (stopped) return;
      if (source !== null) {
        // The stream outlived a short break, so no `hello` will come to say that images can load again.
        retryFailedImages();
        return;
      }
      clearTimeout(retry);
      retry = undefined;
      connect();
    };
    window.addEventListener("online", online);
    connect();
    return () => {
      stopped = true;
      clearTimeout(retry);
      clearTimeout(stable);
      source?.close();
      setStreamState("connecting");
      window.removeEventListener("online", online);
    };
  }, [client]);
}

/**
 * Reads a `changed` message's data.
 *
 * @param data - The message text.
 * @returns The notice, or `null` for text that isn't one.
 */
function parseNotice(data: string): ChangeNotice | null {
  try {
    return readChangeNotice(JSON.parse(data));
  } catch {
    return null;
  }
}

/**
 * Reads a `hello` message's data.
 *
 * @param data - The message text.
 * @returns The hello, or `null` for text that isn't one.
 */
function parseHello(data: string): StreamHello | null {
  try {
    const result = streamHelloSchema.safeParse(JSON.parse(data));
    return result.success ? result.data : null;
  } catch {
    return null;
  }
}
