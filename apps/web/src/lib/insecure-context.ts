// insecure-context.ts: whether the page is served over plain HTTP from somewhere other than this machine. Browsers
// treat localhost as a secure context; anywhere else, HTTP loses service workers, Web Push, and the wake lock.

/** The storage key under which a person's "continue anyway" is remembered on this browser. */
export const INSECURE_CONTEXT_ACKNOWLEDGED_KEY = "lantern.insecure-context-acknowledged";

/** Hosts browsers count as secure even over HTTP. */
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

/**
 * Whether the HTTPS notice applies to a location.
 *
 * @param location - The page's protocol and hostname (`window.location`, or a stand-in in tests).
 * @param location.protocol - `http:` or `https:`.
 * @param location.hostname - The host, without the port; IPv6 literals keep their brackets.
 * @returns True for `http:` on any host other than localhost and its loopback addresses, including `*.localhost`.
 */
export function isInsecureContext(location: { protocol: string; hostname: string }): boolean {
  if (location.protocol !== "http:") return false;
  const host = location.hostname.toLowerCase();
  return !LOCAL_HOSTS.has(host) && !host.endsWith(".localhost");
}

const listeners = new Set<() => void>();

/**
 * Whether the person chose to continue during this page load. Kept in memory as well as in storage, because storage
 * can refuse the write (private mode, blocked site data): without this, the check would keep answering true after
 * "Continue anyway", and anything waiting for the notice to close, such as the welcome, would wait forever.
 */
let acknowledged = false;

/**
 * Whether the notice should show right now: an insecure context that this browser hasn't acknowledged. Read through
 * `useSyncExternalStore`, so the server renders it closed and the client decides after hydration without an effect.
 *
 * @returns True when the page is insecure, the person hasn't continued during this page load, and no acknowledgement
 *   is stored (or storage is unavailable).
 */
export function shouldShowInsecureContextNotice(): boolean {
  if (acknowledged || !isInsecureContext(window.location)) return false;
  try {
    return window.localStorage.getItem(INSECURE_CONTEXT_ACKNOWLEDGED_KEY) === null;
  } catch {
    // Storage can be unavailable (private mode, blocked); then the notice shows on every page, which is fine.
    return true;
  }
}

/**
 * Remembers that the person chose to continue over HTTP, for the rest of this page and on this browser, and tells the
 * notice to close.
 *
 * Side effects: writes {@link INSECURE_CONTEXT_ACKNOWLEDGED_KEY} to localStorage when it can, and calls every
 * subscribed listener.
 */
export function acknowledgeInsecureContext(): void {
  acknowledged = true;
  try {
    window.localStorage.setItem(INSECURE_CONTEXT_ACKNOWLEDGED_KEY, "1");
  } catch {
    // Without storage the notice can't close for good; the in-page flag above closes it for this page at least.
  }
  for (const listener of listeners) listener();
}

/**
 * Subscribes to acknowledgements; the `subscribe` half of `useSyncExternalStore`.
 *
 * @param listener - Called when {@link acknowledgeInsecureContext} runs.
 * @returns The unsubscribe function.
 */
export function subscribeInsecureContext(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
