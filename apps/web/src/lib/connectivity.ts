// connectivity.ts: whether this screen can reach Lantern, for the offline badge and the "not available offline"
// notices, and for TanStack Query's online manager, which pauses queries and queued writes while it says offline.

// `navigator.onLine` alone isn't enough: it stays true when only the server is gone, so the change stream's state
// counts too. And where the server runs in the page itself, as the browser demo's does, it doesn't count at all.
"use client";

import { onlineManager } from "@tanstack/react-query";
import { useSyncExternalStore } from "react";
import { getStreamState, subscribeStreamState, type StreamState } from "./change-stream";

/** Whether Lantern's server runs in this page ({@link serveLocally}): set once, for the page's life. */
let localServer = false;

/**
 * Says that Lantern's server runs in this page, as the browser demo's does in a worker: the browser's connection then
 * has nothing to do with reaching it, so losing it neither pauses queries and queued writes nor shows the offline badge
 * (#1407). Call before the app mounts.
 *
 * Side effects: sets a flag for the page's life.
 */
export function serveLocally(): void {
  localServer = true;
}

/**
 * Whether the server can be reached: the change stream isn't down, and the browser is online, unless the server is
 * the page's own.
 *
 * @param browserOnline - `navigator.onLine`.
 * @param stream - The change stream's state.
 * @param local - Whether the server runs in this page ({@link serveLocally}).
 * @returns True while it can.
 */
export function serverReachable(
  browserOnline: boolean,
  stream: StreamState,
  local: boolean,
): boolean {
  return (browserOnline || local) && stream !== "down";
}

/**
 * Listens for the browser's online and offline events.
 *
 * @param listener - Called on each.
 * @returns Stops listening.
 */
function subscribeBrowser(listener: () => void): () => void {
  window.addEventListener("online", listener);
  window.addEventListener("offline", listener);
  return () => {
    window.removeEventListener("online", listener);
    window.removeEventListener("offline", listener);
  };
}

/**
 * Whether the server is out of reach: the browser is offline (unless the server is the page's own), or the change
 * stream has failed twice in a row.
 *
 * @returns True while offline; false on the server (no window to ask).
 */
export function useOffline(): boolean {
  const browserOnline = useSyncExternalStore(
    subscribeBrowser,
    () => navigator.onLine,
    () => true,
  );
  const stream = useSyncExternalStore<StreamState>(
    subscribeStreamState,
    getStreamState,
    () => "connecting",
  );
  return !serverReachable(browserOnline, stream, localServer);
}

/**
 * Teaches TanStack Query's online manager what Lantern means by online: the browser is (unless the server is the
 * page's own), and the change stream isn't down. Queued writes then pause, are saved with the offline cache, and replay
 * when the stream is back. Call once in the browser.
 *
 * Side effects: replaces the online manager's listener with one on the window's events and the stream's state.
 */
export function connectOnlineManager(): void {
  onlineManager.setEventListener((setOnline) => {
    const update = () => {
      setOnline(serverReachable(navigator.onLine, getStreamState(), localServer));
    };
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    const unsubscribe = subscribeStreamState(update);
    update();
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
      unsubscribe();
    };
  });
}
