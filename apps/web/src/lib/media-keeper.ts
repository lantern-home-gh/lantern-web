// media-keeper.ts: fetches the photos and clips a display is about to show into its own storage, one at a time, and
// stays out of the way: while it's offline, its tab is hidden, or the server fails.

// kept-media.ts is the storage. This decides what to ask for next. Each part of the display says what it wants, and the
// one keeper serves them in turn, so two slideshows never download side by side. It holds on to nothing that grows with
// the library: what's settled is forgotten once nobody wants it, and what's refused has a limit.
// docs/decisions/2160-slideshow-ahead.md says why it's built this way.
"use client";

import { useEffect, useSyncExternalStore } from "react";
import { useOffline } from "./connectivity";
import { canKeepMedia, forgetMedia, isClipPath, keepMedia } from "./kept-media";

/**
 * Who wants pictures ahead, the first served first: the photo viewer, which someone is looking at, then the screensaver,
 * Home's photos card, and the next screensaver.
 */
const SOURCES = ["viewer", "screensaver", "home", "next-screensaver"] as const;

/** One of the keeper's sources. */
export type KeepSource = (typeof SOURCES)[number];

/** How long the keeper waits after a failure. It doubles with each one in a row, up to {@link LONGEST_WAIT_MS}. */
export const FIRST_WAIT_MS = 60_000;

/** The longest it waits after a failure. */
export const LONGEST_WAIT_MS = 15 * 60_000;

/** How long a download may take, so one that hangs, or a clip on a very slow connection, doesn't hold up the rest. */
export const DOWNLOAD_LIMIT_MS = 10 * 60_000;

/** The most addresses remembered as not worth asking for; past it the oldest are forgotten, and may be asked for again. */
export const MAX_REFUSED = 1_000;

/** What one source wants. */
interface Wanted {
  readonly keep: readonly string[];
  readonly spare: readonly string[];
}

// A slideshow always has the photo on screen to spare, so this is one that has gone, or a display someone touched.
const wantsNothing = ({ keep, spare }: Wanted) => keep.length === 0 && spare.length === 0;

/** The storage's calls the keeper makes; tests pass their own. */
export interface KeeperStore {
  readonly keep: typeof keepMedia;
  readonly forget: typeof forgetMedia;
}

/** Downloads what its sources want, one at a time. It starts stopped. */
export class MediaKeeper {
  private readonly wants = new Map<KeepSource, Wanted>();

  private running = false;

  /** The download under way, and who wanted it last. */
  private busy: {
    readonly address: string;
    readonly stop: AbortController;
    source: KeepSource;
  } | null = null;

  /** Kept, and still wanted: not asked about again. */
  private settled = new Set<string>();

  /** Failed, and still wanted: tried again after the others, the longest waiting first. */
  private late = new Set<string>();

  /** Not asked for again on this page load: no room for it, gone from the server, too slow, or a copy that won't draw. */
  private readonly refused = new Set<string>();

  /** Settles once the last download has ended, whatever became of it. */
  private ended: Promise<void> = Promise.resolve();

  private failures = 0;

  private waiting: ReturnType<typeof setTimeout> | null = null;

  /**
   * A keeper, stopped until {@link start}.
   *
   * @param store - The storage's calls.
   */
  constructor(private readonly store: KeeperStore = { keep: keepMedia, forget: forgetMedia }) {}

  /** Starts, or carries on, with what's wanted. Side effects: requests, and writes to the storage. */
  start(): void {
    this.running = true;
    // Much may have happened to the storage since; asking about a picture that's kept costs next to nothing.
    this.settled.clear();
    this.next();
  }

  /** Stops, the download under way included. What's wanted stays, for the next {@link start}. */
  stop(): void {
    this.running = false;
    if (this.waiting !== null) clearTimeout(this.waiting);
    this.waiting = null;
    this.busy?.stop.abort();
  }

  /**
   * Says what a source wants now, in place of what it wanted before. A download still wanted carries on, and a photo
   * nobody wants any more stops. A clip whose turn came before it was here carries on too, for as long as its source
   * shows or wants anything: stopped each time round, a slow connection would download most of it on every pass and
   * never have it.
   *
   * @param source - Who wants it.
   * @param keep - The addresses, the soonest shown first; none to want nothing.
   * @param spare - Others about to be shown, which the screen fetches itself: they mustn't go to make room.
   */
  want(source: KeepSource, keep: readonly string[], spare: readonly string[] = []): void {
    this.wants.set(source, { keep, spare });
    const wanted = new Set(this.wanted());
    this.settled = new Set([...this.settled].filter((address) => wanted.has(address)));
    this.late = new Set([...this.late].filter((address) => wanted.has(address)));
    if (this.busy !== null) {
      const { address, stop } = this.busy;
      if (keep.includes(address)) this.busy.source = source;
      const from = this.wants.get(this.busy.source);
      const goesOn = isClipPath(address) && from !== undefined && !wantsNothing(from);
      if (!wanted.has(address) && !goesOn) stop.abort();
    }
    this.next();
  }

  /**
   * Hears that a picture didn't draw. If it came from the storage, that copy is dropped, since it would be served again
   * every time. It isn't fetched ahead again either: a clip this browser can't play would be downloaded whole for each
   * pass. The screen still asks for it itself, which is what brings back a photo whose copy was damaged.
   *
   * @param address - Its address.
   * @returns Resolves once it's dealt with; never rejects.
   */
  async dropBroken(address: string): Promise<void> {
    if (await this.store.forget([address])) this.refuse(address);
  }

  /**
   * Drops pictures that are no longer the household's to show, such as a hidden photo's. One on its way is stopped, and
   * the storage is cleared only once that download has ended, since it may be past stopping and still be written. They
   * may be asked for again: a photo that only left an album is still in the library.
   *
   * @param addresses - Every address of each.
   * @returns Resolves once they're gone; never rejects.
   */
  async drop(addresses: readonly string[]): Promise<void> {
    if (this.busy !== null && addresses.includes(this.busy.address)) {
      this.busy.stop.abort();
      await this.ended;
    }
    for (const address of addresses) {
      this.settled.delete(address);
      this.late.delete(address);
    }
    await this.store.forget(addresses);
  }

  private wanted(): string[] {
    return SOURCES.flatMap((source) => this.wants.get(source)?.keep ?? []);
  }

  private refuse(address: string): void {
    this.refused.add(address);
    const [oldest] = this.refused;
    if (this.refused.size > MAX_REFUSED && oldest !== undefined) this.refused.delete(oldest);
  }

  private next(): void {
    if (!this.running || this.busy !== null || this.waiting !== null) return;
    const left = this.wanted().filter(
      (address) => !this.settled.has(address) && !this.refused.has(address),
    );
    const address =
      left.find((one) => !this.late.has(one)) ?? [...this.late].find((one) => left.includes(one));
    if (address === undefined) return;
    const source = SOURCES.find((one) => this.wants.get(one)?.keep.includes(address));
    if (source !== undefined) this.ended = this.download(address, source);
  }

  private async download(address: string, source: KeepSource): Promise<void> {
    const stop = new AbortController();
    this.busy = { address, stop, source };
    const limit = setTimeout(() => {
      this.refuse(address);
      stop.abort();
    }, DOWNLOAD_LIMIT_MS);
    const spare = [...this.wants.values()].flatMap((wanted) => [...wanted.keep, ...wanted.spare]);
    const { outcome, status } = await this.store.keep(address, { signal: stop.signal, spare });
    clearTimeout(limit);
    this.busy = null;
    if (outcome === "kept") {
      this.settled.add(address);
      this.failures = 0;
    } else if (outcome === "stopped") {
      // SECURITY: not by the keeper, so everything was erased meanwhile, as when the display is unpaired: nothing more
      // may be stored for the pairing that ended.
      if (!stop.signal.aborted) this.running = false;
    } else if (status === 404 || status === 410) {
      this.refuse(address);
    } else if (outcome === "no-room") {
      // Its size is only known once it's here, so asking again would download it again, each time for nothing. A clip may
      // be over the clips' share, but a photo without room means the disk is full, and the next won't fit either.
      this.refuse(address);
      if (!isClipPath(address)) this.rest();
    } else {
      // Moved to the end, so one picture the server can't send doesn't hold up the others.
      this.late.delete(address);
      this.late.add(address);
      this.rest();
    }
    this.next();
  }

  /** Waits before the next download, longer after each failure in a row, so a server in trouble isn't pressed. */
  private rest(): void {
    if (!this.running) return;
    const wait = Math.min(FIRST_WAIT_MS * 2 ** this.failures, LONGEST_WAIT_MS);
    this.failures += 1;
    this.waiting = setTimeout(() => {
      this.waiting = null;
      this.next();
    }, wait);
  }
}

/** The page's one keeper. */
export const mediaKeeper = new MediaKeeper();

/**
 * Listens for what decides whether the page may fetch ahead: its tab shown or hidden, and a service worker taking over,
 * which on a display's first visit is a moment after it loads.
 *
 * @param listener - Called on each.
 * @returns Stops listening.
 */
function subscribePage(listener: () => void): () => void {
  const worker = "serviceWorker" in navigator ? navigator.serviceWorker : undefined;
  document.addEventListener("visibilitychange", listener);
  worker?.addEventListener("controllerchange", listener);
  return () => {
    document.removeEventListener("visibilitychange", listener);
    worker?.removeEventListener("controllerchange", listener);
  };
}

/**
 * Runs the page's keeper while the display can use it: its storage is ready, its tab is showing, and the server can be
 * reached. Where pictures can't be kept (plain HTTP, the demo), it never runs.
 *
 * @param ready - Whether the storage is this display's and readied. Before then, claiming it may erase everything.
 *
 * Side effects: starts and stops {@link mediaKeeper}; it stops on unmount.
 */
export function useMediaKeeper(ready: boolean): void {
  const offline = useOffline();
  const usable = useSyncExternalStore(
    subscribePage,
    () => document.visibilityState === "visible" && canKeepMedia(),
    () => false,
  );
  const runs = ready && usable && !offline;
  useEffect(() => {
    if (!runs) return undefined;
    mediaKeeper.start();
    return () => {
      mediaKeeper.stop();
    };
  }, [runs]);
}

// A list as one string, so an effect runs again only when what's in it changes. Addresses have no line breaks.
const asKey = (addresses: readonly string[]) => addresses.join("\n");
const fromKey = (key: string) => (key === "" ? [] : key.split("\n"));

/**
 * Has the page's keeper fetch what a component is about to show. Wanting nothing any more, it stops on unmount.
 *
 * @param source - Who wants it; undefined outside a display, where nothing is fetched ahead.
 * @param keep - The addresses, the soonest shown first.
 * @param spare - Others about to be shown, which the screen fetches itself.
 *
 * Side effects: {@link MediaKeeper.want}.
 */
export function useKeepAhead(
  source: KeepSource | undefined,
  keep: readonly string[],
  spare: readonly string[] = [],
): void {
  const keepKey = asKey(keep);
  const spareKey = asKey(spare);
  useEffect(() => {
    if (source !== undefined) mediaKeeper.want(source, fromKey(keepKey), fromKey(spareKey));
  }, [source, keepKey, spareKey]);
  // Apart from the effect above: clearing between two lists would stop a download both want.
  useEffect(() => {
    if (source === undefined) return undefined;
    return () => {
      mediaKeeper.want(source, []);
    };
  }, [source]);
}
