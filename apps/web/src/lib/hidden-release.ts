// hidden-release.ts: the release an admin hid the update notice for, kept on this browser, so the notice stays away
// until a newer release than that one is out.

/** The storage key under which the hidden release's version is kept. */
const HIDDEN_RELEASE_KEY = "lantern.release-hidden";

const listeners = new Set<() => void>();

// The version whose notice this browser hid, or null when none was hidden or storage can't be read.
function readHiddenRelease(): string | null {
  try {
    return window.localStorage.getItem(HIDDEN_RELEASE_KEY);
  } catch {
    // Storage can be unavailable (private mode, blocked); then the notice shows on every page, which is fine.
    return null;
  }
}

/**
 * Hides the notice for a release on this browser, and tells the notice to go. Side effect: writes localStorage, where
 * it can.
 *
 * @param version - The release's version.
 */
export function hideRelease(version: string): void {
  try {
    window.localStorage.setItem(HIDDEN_RELEASE_KEY, version);
  } catch {
    // Without storage the notice comes back on the next load; it goes for this page at least.
  }
  hiddenInMemory = version;
  for (const listener of listeners) listener();
}

// The choice for this page, for when storage refused it.
let hiddenInMemory: string | null = null;

/**
 * The version hidden on this browser or, where storage refused it, on this page. Read through
 * `useSyncExternalStore`, so the server renders no notice and the client decides after hydration.
 *
 * @returns The version, or null.
 */
export function hiddenRelease(): string | null {
  return readHiddenRelease() ?? hiddenInMemory;
}

/**
 * Subscribes to hiding; the `subscribe` half of `useSyncExternalStore`.
 *
 * @param listener - Called when {@link hideRelease} runs.
 * @returns The unsubscribe function.
 */
export function subscribeHiddenRelease(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
