// media-routes.ts: which of the service worker's rules answers a request for a photo or a clip, and the part of a
// display's rules that keeps what it fetches.

// Apart from sw.ts, which can't be imported outside a worker, so the choices can be tested.

import type { SerwistPlugin } from "serwist";
import { isClipPath, markShown, mediaEpoch, mediaPath, storeMedia } from "./kept-media";

/** The parts of a request the choice rests on. */
export type MediaRequest = Pick<Request, "method" | "url" | "cache" | "referrer">;

/** `display-still` and `display-clip` keep up to 1 GB (kept-media.ts); `app-still` keeps 200 photos. */
export type MediaRule = "display-still" | "display-clip" | "app-still";

/**
 * Chooses the rule for a request. A display is told by the page that asks: the referrer is on every request, since
 * pages send `Referrer-Policy: same-origin`, and a rule has to choose at once, before a client could be looked up.
 * Without one, the app's rule applies, which keeps less.
 *
 * @param request - The request.
 * @returns The rule, or null to leave it to the browser: one that isn't for media, or that asks for no stored copy
 *   (`no-store`), as fetching ahead does to store its own, and the report of a failed image does to hear from the
 *   server; or a clip in the app, where one of up to 100 MB isn't worth a phone's space (PHO-7).
 */
export function mediaRuleFor(request: MediaRequest): MediaRule | null {
  const path = mediaPath(request.url);
  if (request.method !== "GET" || request.cache === "no-store") return null;
  if (!path.startsWith("/api/v1/media/")) return null;
  const clip = isClipPath(path);
  if (isDisplayPage(request.referrer)) return clip ? "display-clip" : "display-still";
  return clip ? null : "app-still";
}

/**
 * Whether a page's address is the wall display's.
 *
 * @param referrer - The address; empty or `about:client` when the request doesn't say.
 * @returns True for `/display` and everything under it.
 */
function isDisplayPage(referrer: string): boolean {
  return URL.canParse(referrer) && /^\/display(?:\/|$)/.test(new URL(referrer).pathname);
}

/** What the plugin's steps hand on for one request. */
interface PictureState {
  epoch?: number | null;
}

/** The part of the worker's event used here; its own type is in the webworker lib, which sw.ts says why we leave out. */
interface WaitingEvent {
  waitUntil(promise: Promise<unknown>): void;
}

/**
 * The plugin that keeps a display's pictures in its store, in place of Serwist's own write to the cache, which can't
 * count bytes. Its steps never throw, since that would take the picture off the screen.
 *
 * @returns The plugin, for a strategy whose `cacheName` is `MEDIA_CACHE`.
 */
export function keepShownMedia(): SerwistPlugin {
  return {
    requestWillFetch: async ({ request, state }) => {
      const shared: PictureState | undefined = state;
      if (shared !== undefined) shared.epoch = await mediaEpoch();
      return request;
    },
    // Serwist calls this with a copy of the answer, once the screen has its own, and keeps the worker up until it's
    // done. Null, so Serwist stores nothing itself.
    cacheWillUpdate: async ({ request, response, state }) => {
      const shared: PictureState | undefined = state;
      await storeMedia(request.url, response, shared?.epoch ?? null);
      return null;
    },
    cachedResponseWillBeUsed: ({ request, cachedResponse, event }) => {
      if (cachedResponse) (event as WaitingEvent).waitUntil(markShown([request.url]));
      return Promise.resolve(cachedResponse);
    },
  };
}
