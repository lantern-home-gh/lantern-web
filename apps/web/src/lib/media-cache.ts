// media-cache.ts: warming a photo into the service worker's cache, so a screen shows it with the server gone.

import { apiEndpoint } from "@app/shared";
import { mediaSrc, storedMediaTicket } from "./media-src";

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
