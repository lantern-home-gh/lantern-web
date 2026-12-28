// media-cache.ts: the service worker's cache of Lantern's own photos: its name, shared by the worker that fills it and
// the sign-out that empties it, and warming a photo into it so a display shows it with the server gone.

import { apiEndpoint } from "@app/shared";
import { mediaSrc, storedMediaTicket } from "./media-src";

/** The Cache Storage cache the service worker keeps `/api/v1/media/` responses in. */
export const MEDIA_CACHE = "lantern-media";

const warmed = new Set<string>();

/**
 * Fetches a photo once, so the service worker keeps it for offline use. Without a service worker (development) this
 * only fills the browser's own cache.
 *
 * @param url - A `/api/v1/media/` address from the wire; in the mobile app it's fetched from the household's server
 *   with the media ticket, into the WebView's own cache.
 *
 * Side effects: one request per address per page load.
 */
export function warmMedia(url: string): void {
  if (warmed.has(url) || typeof fetch === "undefined") return;
  warmed.add(url);
  const endpoint = apiEndpoint();
  const address = mediaSrc(url, endpoint, storedMediaTicket()) ?? url;
  void fetch(address, { credentials: endpoint === null ? "same-origin" : "omit" }).catch(() => {
    warmed.delete(url);
  });
}
