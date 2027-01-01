// kept-media.ts: the photos and clips a display keeps in its own storage: what fits, what goes first, and erasing them.

// The files are in Cache Storage, and a ledger beside them in IndexedDB says how big each is and when it was last
// shown, which Cache Storage doesn't. The service worker writes both as it fetches a picture for a screen
// (media-routes.ts), and the page as it fetches one ahead (keepMedia). Nothing here imports React, so the worker can
// use it. docs/decisions/2159-display-media-store.md says why it's built this way.

import { apiEndpoint, nowInstant } from "@app/shared";
import {
  createStore,
  delMany,
  entries,
  get,
  getMany,
  set,
  setMany,
  update,
  type UseStore,
} from "idb-keyval";

/** The Cache Storage cache that Lantern's own photos are kept in, on displays and in the app alike. */
export const MEDIA_CACHE = "lantern-media";

/** The most a display keeps: 1 GiB. Less where the browser allows the site little ({@link mediaBudget}). */
export const MAX_KEPT_BYTES = 1024 ** 3;

/** The clips' share of it: one may be 100 MB, so without a limit ten would push out every photo. */
export const CLIP_SHARE = 0.4;

/** How long the times pictures were shown wait to be written together, which spares a Raspberry Pi's SD card. */
export const SHOWN_DELAY_MS = 60_000;

/** The ledger's one key that isn't a picture's path: how many times everything kept has been erased. */
const EPOCH_KEY = "epoch";

/** Next.js adds `Vary` to its answers, but a media address names one picture whatever else is asked. */
const MATCH = { ignoreVary: true } as const;

/** What the ledger holds about one kept file. */
export interface KeptFile {
  /** Its size, measured: Next.js drops `Content-Length` from a route's answer. */
  readonly bytes: number;
  /** When it was last shown, or fetched to be shown, in epoch milliseconds; 0 for one kept before the ledger. */
  readonly at: number;
}

/** What became of a picture to keep. */
export interface KeepResult {
  /**
   * `kept`, now or already; `failed`, the server didn't send it; `no-room`, it doesn't fit, even with others gone;
   * `stopped`, by the caller, by everything being erased meanwhile, or because nothing can be kept here.
   */
  readonly outcome: "kept" | "failed" | "no-room" | "stopped";
  /** What the server answered when it `failed`; absent when it couldn't be reached. */
  readonly status?: number;
}

/** How to fetch a picture ahead. */
export interface KeepOptions {
  /** Stops the download. */
  readonly signal?: AbortSignal;
  /** Addresses that mustn't go to make room for this one, such as the others about to be shown. */
  readonly spare?: readonly string[];
}

let opened: UseStore | undefined;

/**
 * The ledger, opened on first use and kept, since each `createStore` opens another connection (offline-cache.ts). A
 * database of its own: idb-keyval can't add a store to one that exists.
 *
 * @returns The store.
 */
function ledger(): UseStore {
  opened ??= createStore("lantern-media", "kept");
  return opened;
}

/**
 * The key a picture is kept under.
 *
 * @param address - A media address, relative or whole.
 * @returns Its path.
 */
export function mediaPath(address: string): string {
  return new URL(address, "https://lantern.invalid").pathname;
}

/**
 * Whether an address is a video's clip rather than a still.
 *
 * @param path - A media address's path.
 * @returns True for a clip.
 */
export function isClipPath(path: string): boolean {
  return path.endsWith(".clip.mp4");
}

/**
 * Chooses what goes so a picture fits: the least recently shown first, and for a clip, clips first while they're over
 * their share.
 *
 * @param files - What's kept, by path.
 * @param incoming - The picture to fit.
 * @param incoming.path - Its path; a copy already kept under it is replaced, so it isn't counted.
 * @param incoming.bytes - Its size.
 * @param budget - The most to keep, in bytes.
 * @param spare - Paths that mustn't go.
 * @returns The paths to remove, or null when it can't fit, and then nothing should go.
 */
export function victimsFor(
  files: ReadonlyMap<string, KeptFile>,
  incoming: { readonly path: string; readonly bytes: number },
  budget: number,
  spare: ReadonlySet<string> = new Set(),
): string[] | null {
  const others = [...files]
    .filter(([path]) => path !== incoming.path)
    // Files from before the ledger share a time of 0; their ids begin with when they were made, so the oldest go first.
    .sort(([a, x], [b, y]) => x.at - y.at || (a < b ? -1 : 1));
  const gone = new Set<string>();
  // Marks the oldest of these to go until the picture fits beside the rest; false when it still doesn't.
  const fit = (counted: typeof others, limit: number): boolean => {
    let over = counted.reduce((sum, [, file]) => sum + file.bytes, incoming.bytes) - limit;
    for (const [path, file] of counted) {
      if (over <= 0) break;
      if (!spare.has(path)) {
        gone.add(path);
        over -= file.bytes;
      }
    }
    return over <= 0;
  };
  if (isClipPath(incoming.path)) {
    const clips = others.filter(([path]) => isClipPath(path));
    if (!fit(clips, budget * CLIP_SHARE)) return null;
  }
  const left = others.filter(([path]) => !gone.has(path));
  if (!fit(left, budget)) return null;
  return [...gone];
}

/**
 * How much may be kept now: {@link MAX_KEPT_BYTES}, or half of what the browser allows the site if that's less, which
 * leaves the offline data and the queued writes room. Asked each time, since it changes as the disk fills.
 *
 * @returns Bytes.
 */
async function mediaBudget(): Promise<number> {
  try {
    const { quota } = await navigator.storage.estimate();
    return quota === undefined ? MAX_KEPT_BYTES : Math.min(MAX_KEPT_BYTES, Math.floor(quota / 2));
  } catch {
    // Safari before 17 can't say; a refused write then finds the limit (storeMedia).
    return MAX_KEPT_BYTES;
  }
}

/**
 * What the ledger says is kept.
 *
 * @returns Each file by its path.
 */
async function keptFiles(): Promise<Map<string, KeptFile>> {
  const rows = await entries<string, KeptFile | number>(ledger());
  return new Map(
    rows.filter(
      (row): row is [string, KeptFile] => row[0] !== EPOCH_KEY && typeof row[1] === "object",
    ),
  );
}

/**
 * Removes files, each before its ledger row: a row left alone is put right by {@link prepareKeptMedia}, and a file left
 * alone would take room nobody counts until then.
 *
 * @param paths - Their paths.
 * @returns Whether any of them was kept.
 */
async function remove(paths: readonly string[]): Promise<boolean> {
  if (paths.length === 0) return false;
  const cache = await caches.open(MEDIA_CACHE);
  const gone = await Promise.all(paths.map((path) => cache.delete(path, MATCH)));
  await delMany([...paths], ledger());
  return gone.includes(true);
}

/**
 * Which erasure the store is at. Read before a picture is asked for and again once it's written: if everything was
 * erased in between, the picture belongs to a pairing that has ended and goes too. A count in IndexedDB rather than a
 * variable, since the page erases while the worker may be writing.
 *
 * @returns The count, or null when the ledger can't be read, and then nothing may be kept.
 */
export async function mediaEpoch(): Promise<number | null> {
  try {
    return (await get<number>(EPOCH_KEY, ledger())) ?? 0;
  } catch {
    return null;
  }
}

/**
 * Whether an answer is a whole picture. A 206 is part of one, and a page sent in the picture's place, such as a proxy's
 * notice, would be shown for good: nothing here expires.
 *
 * @param response - The server's answer.
 * @returns True to keep it.
 */
function isWholePicture(response: Response): boolean {
  return (
    response.status === 200 && /^(?:image|video)\//.test(response.headers.get("content-type") ?? "")
  );
}

/**
 * Keeps an answer, making room for it first. Side effects: reads the answer's body, or cancels it when it can't be
 * kept; writes and deletes in Cache Storage and the ledger.
 *
 * @param address - The picture's address.
 * @param response - The server's answer to a request without a range.
 * @param epoch - {@link mediaEpoch}, from before the request was sent.
 * @param spare - Addresses that mustn't go to make room.
 * @returns What became of it; never rejects.
 */
export async function storeMedia(
  address: string,
  response: Response,
  epoch: number | null,
  spare: readonly string[] = [],
): Promise<KeepResult["outcome"]> {
  const path = mediaPath(address);
  if (epoch === null || !isWholePicture(response)) {
    // The worker hands over a copy of what the screen is reading; left unread, it would collect in memory. Not awaited:
    // cancelling one of two copies settles only once the other ends, which for a paused clip may be never.
    void response.body?.cancel().catch(() => undefined);
    return epoch === null ? "stopped" : "failed";
  }
  let blob: Blob;
  try {
    // A body cut off part way rejects here, so half a picture is never kept.
    blob = await response.blob();
  } catch {
    return "failed";
  }
  // The page and the worker may both be storing, and then briefly go over by what the other adds; the next one to store
  // puts it right, since it counts what's there.
  const makeRoom = async (refused: boolean): Promise<boolean> => {
    await writeShown();
    const files = await keptFiles();
    const kept = [...files.values()].reduce((sum, file) => sum + file.bytes, 0);
    const budget = Math.min(await mediaBudget(), refused ? kept * 0.9 : MAX_KEPT_BYTES);
    const gone = victimsFor(
      files,
      { path, bytes: blob.size },
      budget,
      new Set(spare.map(mediaPath)),
    );
    if (gone === null) return false;
    await remove(gone);
    return true;
  };
  try {
    if (!(await makeRoom(false))) return "no-room";
    const cache = await caches.open(MEDIA_CACHE);
    const headers = new Headers(response.headers);
    // The body was decoded as it was read, and varies with nothing.
    headers.delete("content-encoding");
    headers.delete("vary");
    try {
      await cache.put(path, new Response(blob, { headers }));
    } catch (error) {
      if (!(error instanceof DOMException) || error.name !== "QuotaExceededError") throw error;
      // The disk is fuller than the browser's estimate said, which is ordinary on a small one. A tenth more than this
      // picture needs goes, since the offline data and the queued writes share what's left. Then once more, no further.
      if (!(await makeRoom(true))) return "no-room";
      await cache.put(path, new Response(blob, { headers }));
    }
    await set(path, { bytes: blob.size, at: nowInstant().epochMilliseconds }, ledger());
    if ((await mediaEpoch()) === epoch) return "kept";
    await remove([path]);
    return "stopped";
  } catch {
    // A file without its row would take room nobody counts.
    await remove([path]).catch(() => undefined);
    return "no-room";
  }
}

/** When each picture shown since the last write was shown, by path. */
const shown = new Map<string, number>();
let writing: Promise<void> | null = null;

/**
 * Notes that pictures are on screen, so they're the last to go. The times are written together after
 * {@link SHOWN_DELAY_MS}; ones lost with the page or the worker only make a picture look older.
 *
 * @param addresses - Their addresses; one that isn't kept is passed over.
 * @returns Resolves once they're written, for the worker to stay up that long; never rejects.
 */
export function markShown(addresses: readonly string[]): Promise<void> {
  const at = nowInstant().epochMilliseconds;
  for (const address of addresses) shown.set(mediaPath(address), at);
  writing ??= new Promise((resolve) => {
    setTimeout(() => {
      writing = null;
      void writeShown()
        .catch(() => undefined)
        .then(resolve);
    }, SHOWN_DELAY_MS);
  });
  return writing;
}

/** Writes the times noted so far. Side effects: updates the ledger's rows. */
async function writeShown(): Promise<void> {
  const noted = [...shown];
  shown.clear();
  if (noted.length === 0) return;
  const files = await getMany<KeptFile | undefined>(
    noted.map(([path]) => path),
    ledger(),
  );
  await setMany(
    noted.flatMap(([path, at], index): [string, KeptFile][] => {
      const file = files[index];
      return file === undefined ? [] : [[path, { ...file, at }]];
    }),
    ledger(),
  );
}

/**
 * Whether this page's media addresses are its own server's and it has somewhere to keep them: not over plain HTTP,
 * where there's no Cache Storage, and not in the phone app or the demo, whose server is elsewhere.
 *
 * @returns True when the store can be used.
 */
function hasMediaStore(): boolean {
  return (
    typeof caches !== "undefined" && typeof indexedDB !== "undefined" && apiEndpoint() === null
  );
}

/**
 * Whether fetching pictures ahead is any use here: there's a store, and a service worker to answer from it.
 *
 * @returns True when {@link keepMedia} can keep something.
 */
export function canKeepMedia(): boolean {
  return (
    hasMediaStore() && "serviceWorker" in navigator && navigator.serviceWorker.controller !== null
  );
}

/** The downloads {@link keepMedia} has under way, which erasing everything stops. */
const downloads = new Set<AbortController>();

/**
 * Fetches a picture before it's shown and keeps it, from the page: a worker's event may be cut off in the middle of a
 * 100 MB clip. One already kept isn't fetched again, and counts as shown, so it's still there when its turn comes.
 *
 * @param address - A `/api/v1/media/` address, as the wire has it.
 * @param options - What may stop it, and what it mustn't push out.
 * @returns What became of it; never rejects. Side effects: a request, and {@link storeMedia}'s.
 */
export async function keepMedia(address: string, options: KeepOptions = {}): Promise<KeepResult> {
  if (!canKeepMedia() || options.signal?.aborted === true) return { outcome: "stopped" };
  const download = new AbortController();
  const stop = () => {
    download.abort();
  };
  options.signal?.addEventListener("abort", stop);
  downloads.add(download);
  try {
    const epoch = await mediaEpoch();
    const cache = await caches.open(MEDIA_CACHE);
    if ((await cache.match(mediaPath(address), MATCH)) !== undefined) {
      void markShown([address]);
      return { outcome: "kept" };
    }
    // no-store keeps a second copy out of the browser's own cache, and passes the service worker by (media-routes.ts).
    const response = await fetch(address, {
      cache: "no-store",
      priority: "low",
      signal: download.signal,
    });
    const outcome = await storeMedia(address, response, epoch, options.spare);
    if (download.signal.aborted && outcome === "failed") return { outcome: "stopped" };
    return outcome === "failed" ? { outcome, status: response.status } : { outcome };
  } catch {
    return { outcome: download.signal.aborted ? "stopped" : "failed" };
  } finally {
    options.signal?.removeEventListener("abort", stop);
    downloads.delete(download);
  }
}

/**
 * Drops pictures from the store, such as one whose kept copy doesn't draw: it would be served again every time.
 *
 * @param addresses - Their addresses.
 * @returns Whether any of them was kept; never rejects. Side effects: deletes from Cache Storage and the ledger.
 */
export async function forgetMedia(addresses: readonly string[]): Promise<boolean> {
  if (!hasMediaStore()) return false;
  try {
    return await remove(addresses.map(mediaPath));
  } catch {
    return false;
  }
}

/** Asks the browser not to clear the site's storage when the disk fills, unless it has agreed already. */
async function askToPersist(): Promise<void> {
  try {
    if (!(await navigator.storage.persisted())) await navigator.storage.persist();
  } catch {
    // Some web views refuse or don't have it: the pictures are then kept for as long as the browser likes.
  }
}

/**
 * Readies a paired display's store: asks the browser not to clear it when the disk fills, and squares the ledger with
 * the files, counting the ones kept before there was a ledger and dropping rows whose files the browser removed. For
 * displays only, since Firefox puts the question to the person. Side effects: may change the site's storage to
 * persistent; writes the ledger.
 *
 * @returns Resolves when the ledger is right, whether or not the browser has answered; never rejects.
 */
export async function prepareKeptMedia(): Promise<void> {
  if (!hasMediaStore()) return;
  // Not awaited: Firefox's question stays open until someone answers it, and nobody may be able to on a wall.
  void askToPersist();
  try {
    // The ledger first: a file the worker writes meanwhile has no row in this reading, and keeps the one it gets.
    const files = await keptFiles();
    const cache = await caches.open(MEDIA_CACHE);
    const paths = new Set((await cache.keys()).map((request) => mediaPath(request.url)));
    await delMany(
      [...files.keys()].filter((path) => !paths.has(path)),
      ledger(),
    );
    for (const path of paths) {
      if (files.has(path)) continue;
      const kept = await cache.match(path, MATCH);
      if (kept === undefined) continue;
      const { size } = await kept.blob();
      await update<KeptFile>(path, (row) => row ?? { bytes: size, at: 0 }, ledger());
    }
  } catch {
    // Without its ledger nothing new is kept (mediaEpoch), and what's there still shows.
  }
}

/**
 * Erases every picture kept, and stops the ones on their way: the next person or pairing mustn't see them.
 *
 * @returns Resolves when they're gone; never rejects. Side effects: aborts downloads, deletes the cache, and empties
 *   the ledger but for its count of erasures.
 */
export async function clearKeptMedia(): Promise<void> {
  for (const download of downloads) download.abort();
  shown.clear();
  const ledgered = typeof indexedDB !== "undefined";
  // SECURITY: the count goes up before anything is deleted. A picture being written in the page or the worker either
  // lands before the deletion and goes with the rest, or sees the new count and removes itself.
  if (ledgered) {
    await update<number>(EPOCH_KEY, (count) => (count ?? 0) + 1, ledger()).catch(() => undefined);
  }
  if (typeof caches !== "undefined") await caches.delete(MEDIA_CACHE).catch(() => false);
  if (ledgered) {
    await keptFiles()
      .then((files) => delMany([...files.keys()], ledger()))
      .catch(() => undefined);
  }
}
