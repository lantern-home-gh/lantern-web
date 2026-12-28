// host.ts: the mobile app around Lantern's bundle: the server and token it gives, and what it does when the person signs
// out or the server turns the token away. Absent on the web, where nothing here changes anything.

// The contract is docs/decisions/979-app-bundle.md's: `lantern-mobile` defines `window.lanternHost` before the
// bundle's scripts run, having read the token from the Keychain or Keystore behind the device's biometrics.

import { apiFetch, mediaTicketSchema, nowInstant, setApiEndpoint } from "@app/shared";
import { setMediaTicket } from "./media-src";

/** What the mobile app gives the bundle. */
export interface LanternHost {
  /** The household's server, such as `https://lantern.example.com`, without a trailing slash. */
  readonly baseUrl: string;
  /** The app token, kept in memory by the host. */
  token(): string;
  /**
   * The server no longer takes the token (signed out from More, a new password, a reset): forget it and ask the person
   * to sign in again.
   *
   * @param unsaved - Whether changes made offline were waiting, and are lost.
   */
  refused(unsaved: boolean): void;
  /** The person signed out in the app: revoke the token on the server, forget it, and ask to sign in again. */
  signOut(): Promise<void>;
  /** The app lock, where the app offers one: More → Phones shows its switch. */
  readonly lock?: HostLock;
  /**
   * A native bottom bar, where the app draws one (iOS's Liquid Glass): the app then sends it the tabs and hides its
   * own CSS bar. An app without it keeps the CSS bar.
   */
  readonly tabBar?: HostTabBar;
}

/** One tab of the native bar. */
export interface HostTab {
  /** The tab's id, which a tap reports back. */
  readonly id: string;
  /** Its label, translated. */
  readonly label: string;
  /** An SF Symbol's name for its icon, such as `calendar`. */
  readonly symbol: string;
  /** The badge's text, such as `2` or `9+`, or null for none. */
  readonly badge: string | null;
  /** What a screen reader says for it: the label, and the badge's words when there is one. */
  readonly accessibilityLabel: string;
}

/** The app's look, which the native bar follows (#1641). */
export interface HostTabBarAppearance {
  /** The app's light or dark theme, which can differ from the phone's own. */
  readonly scheme: "light" | "dark";
  /** The theme's accent, as `#rrggbb`: the current tab. */
  readonly accent: string;
  /** What reads on the accent, as `#rrggbb`, for anything the app draws filled with it. */
  readonly onAccent: string;
}

/** What the native bar answers each update with. */
export interface HostTabBarAnswer {
  /**
   * The room the bar takes at the web view's foot, in CSS pixels with the bottom safe area, which the screens keep
   * clear; the same while it's only hidden for a moment (the keyboard, a dialog), so nothing jumps.
   */
  readonly room: number;
  /** The display's corner radius in CSS pixels, where the app can tell, which sheets at the screen's foot curve with. */
  readonly screenRadius?: number;
}

/** Everything the native bar shows, sent whole on every change. */
export interface HostTabBarState {
  /** Whether it's on screen: false on a wide window, while the keyboard is up, and under a dialog or sheet. */
  readonly visible: boolean;
  /**
   * Whether it has slid away while the person scrolls down through a screen, coming back on scrolling up or near the
   * top. Optional, so an app that doesn't know it keeps the bar in place.
   */
  readonly scrolledAway?: boolean;
  /** The app's own look, which can differ from the phone's; an app that doesn't know it follows the phone (#1641). */
  readonly appearance?: HostTabBarAppearance;
  readonly tabs: readonly HostTab[];
  /**
   * The current tab's id, or null when none leads where the app is. There's no `add` field: the bar holds tabs only,
   * so an app that reads one for a round add button finds none (#1654).
   */
  readonly selected: string | null;
}

/** The native bottom bar's side of the contract (docs/decisions/979-app-bundle.md). */
export interface HostTabBar {
  /**
   * Shows, updates, or hides the bar.
   *
   * @param state - Everything it shows.
   * @returns The room it takes, and the display's corner radius where the app can tell.
   */
  update(state: HostTabBarState): Promise<HostTabBarAnswer>;
  /**
   * Listens for taps on its tabs.
   *
   * @param listener - Called with the id tapped.
   * @returns The unsubscribe.
   */
  onTap(listener: (id: string) => void): () => void;
}

/**
 * The app's lock: whether it asks for the device's biometrics or screen lock before reading the token when it opens,
 * and the switch for it, kept by the app.
 */
export interface HostLock {
  /** Whether the lock was on when the app opened. */
  readonly enabled: boolean;
  /**
   * Turns the lock on or off from the next time the app opens.
   *
   * @param on - Whether to ask.
   */
  set(on: boolean): Promise<void>;
}

declare global {
  interface Window {
    /**
     * Set by the mobile app before the bundle runs: the host, or a promise of it while the app reads the token from the
     * Keychain or Keystore (`null` when nobody is signed in); undefined in a browser.
     */
    lanternHost?: LanternHost | Promise<LanternHost | null>;
  }
}

/** The host once the bundle has it: set by {@link installHost}. */
let installed: LanternHost | null = null;

/**
 * The host, when Lantern runs inside the mobile app and the bundle has installed it.
 *
 * @returns It, or `null` in a browser or before {@link installHost}.
 */
export function lanternHost(): LanternHost | null {
  return installed;
}

/**
 * Waits for the mobile app's host, which may arrive as a promise.
 *
 * @returns The host, or `null` in a browser or when nobody is signed in.
 */
export async function waitForHost(): Promise<LanternHost | null> {
  if (typeof window === "undefined" || window.lanternHost === undefined) return null;
  return window.lanternHost;
}

/**
 * Points every API request at the host's server with its token, and keeps the host for the screens that ask for it
 * (sign-out, a refused token).
 *
 * @param host - The host, from {@link waitForHost}.
 * Side effects: sets apiFetch's endpoint (`setApiEndpoint`).
 */
export function installHost(host: LanternHost): void {
  installed = host;
  setApiEndpoint({ baseUrl: host.baseUrl, token: () => host.token() });
}

/** How long before a ticket's end the next one is asked for, and how soon to try again after a failure. */
const TICKET_EARLY_MS = 60 * 60 * 1000;
const TICKET_RETRY_MS = 60 * 1000;

/** When the last ticket stops working, in epoch milliseconds; null before the first arrives. */
let ticketEndsAt: number | null = null;
/** The timer for the next ask, and the ask under way, so a ticket is never asked for twice at once. */
let nextAsk: ReturnType<typeof setTimeout> | null = null;
let asking: Promise<void> | null = null;
let watchingReturns = false;

/**
 * Whether the app should ask for a new ticket now: it has none, or its ticket ends within the hour.
 *
 * @param endsAt - When the ticket ends, in epoch milliseconds; null for none.
 * @param now - The wall clock, in epoch milliseconds.
 * @returns True when a new one is due.
 */
export function mediaTicketDue(endsAt: number | null, now: number): boolean {
  return endsAt === null || endsAt - now <= TICKET_EARLY_MS;
}

/**
 * Asks for the next ticket after a while, in place of any ask already waiting.
 *
 * @param delayMs - How long to wait.
 * Side effects: one timer.
 */
function askAfter(delayMs: number): void {
  if (nextAsk !== null) clearTimeout(nextAsk);
  nextAsk = setTimeout(() => {
    nextAsk = null;
    void keepMediaTicket();
  }, delayMs);
}

/**
 * Asks for a ticket once, keeps it, and sets the timer for the next.
 *
 * Side effects: `POST /api/v1/me/media-ticket`; `setMediaTicket`; one timer.
 */
async function askForTicket(): Promise<void> {
  try {
    const { ticket, expiresAt } = await apiFetch(mediaTicketSchema, "/me/media-ticket", {
      method: "POST",
    });
    setMediaTicket(ticket);
    ticketEndsAt = expiresAt.epochMilliseconds;
    askAfter(
      Math.max(
        expiresAt.epochMilliseconds - nowInstant().epochMilliseconds - TICKET_EARLY_MS,
        TICKET_RETRY_MS,
      ),
    );
  } catch {
    // Offline or refused: the stored ticket serves cached images meanwhile, and a refused token signs the app out
    // through /me.
    askAfter(TICKET_RETRY_MS);
  }
}

/**
 * Asks for a new ticket at once when the app comes back to the screen or online and its ticket is due by the wall
 * clock.
 *
 * NOTE: the timer alone isn't enough. A timer doesn't run while the app is suspended or the phone sleeps, so after a
 * night in the background it fires hours after the ticket ended, and until then every image the WebView hadn't cached
 * is refused (#2047). A new ticket changes every media address, so images that failed load again.
 *
 * Side effects: listens for `visibilitychange` and `online`, once per page.
 */
function watchReturns(): void {
  if (watchingReturns || typeof document === "undefined") return;
  watchingReturns = true;
  const check = () => {
    if (document.visibilityState !== "visible") return;
    if (mediaTicketDue(ticketEndsAt, nowInstant().epochMilliseconds)) void keepMediaTicket();
  };
  document.addEventListener("visibilitychange", check);
  window.addEventListener("online", check);
}

/**
 * Keeps the app's media ticket fresh: asks for one now and before each ends, trying again a minute after a failure,
 * and at once when the app comes back with its ticket due (`watchReturns`). The bundle awaits the first, or the
 * failure, before it renders, so images never load without one.
 *
 * @returns Resolves once this attempt is over, whether it worked; a call while one is under way joins it.
 * Side effects: `POST /api/v1/me/media-ticket` now and about once a day; `setMediaTicket`; listens for the app's
 * return.
 */
export function keepMediaTicket(): Promise<void> {
  watchReturns();
  asking ??= askForTicket().finally(() => {
    asking = null;
  });
  return asking;
}
