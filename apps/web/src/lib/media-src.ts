// media-src.ts: the address an image or a clip loads from: the wire's own on the web, or, in the mobile app, the
// household's server's with a media ticket, since an <img> can't send the app token (docs/decisions/979-app-bundle.md).

// The host keeps the ticket fresh (keepMediaTicket in host.ts) and the last one is kept in localStorage, so an app
// opened offline still asks for the addresses its WebView cached.

import { apiEndpoint, type ApiEndpoint } from "@app/shared";
import { useSyncExternalStore } from "react";

const TICKET_KEY = "lantern.media-ticket";

let ticket: string | null = null;
const listeners = new Set<() => void>();

/**
 * Keeps a new ticket and tells the components drawing media.
 *
 * @param next - The ticket.
 * Side effects: writes it to localStorage, when there is one.
 */
export function setMediaTicket(next: string): void {
  ticket = next;
  try {
    localStorage.setItem(TICKET_KEY, next);
  } catch {
    // A WebView without storage only loses the offline case.
  }
  for (const listener of listeners) listener();
}

/**
 * The ticket last kept, from memory or, after a launch, from localStorage.
 *
 * @returns It, or `null` before the first.
 */
export function storedMediaTicket(): string | null {
  if (ticket !== null) return ticket;
  try {
    ticket = localStorage.getItem(TICKET_KEY);
  } catch {
    ticket = null;
  }
  return ticket;
}

/** Turns a wire address into the one to load: a string stays a string, and no address stays none. */
export interface MediaSrc {
  (url: string): string;
  (url: string | null | undefined): string | undefined;
}

/**
 * Where a media address loads from.
 *
 * @param url - A Lantern media address from the wire (`/api/v1/media/…`), or none.
 * @param endpoint - The app's server and token; `null` on the web.
 * @param current - The media ticket.
 * @returns The address unchanged on the web; in the app, the server's with the ticket; `undefined` for none.
 */
export function mediaSrc(
  url: string | null | undefined,
  endpoint: ApiEndpoint | null,
  current: string | null,
): string | undefined {
  if (url === null || url === undefined || url === "") return undefined;
  if (endpoint === null) return url;
  const joiner = url.includes("?") ? "&" : "?";
  return `${endpoint.baseUrl}${url}${joiner}ticket=${encodeURIComponent(current ?? "")}`;
}

/**
 * Turns media addresses into the ones to load, kept current as the ticket is renewed.
 *
 * @returns A function from a wire address to the one to load, `undefined` for none.
 */
export function useMediaSrc(): MediaSrc {
  const current = useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    storedMediaTicket,
    () => null,
  );
  const endpoint = apiEndpoint();
  return ((url: string | null | undefined) => mediaSrc(url, endpoint, current)) as MediaSrc;
}
