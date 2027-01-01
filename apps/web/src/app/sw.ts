// sw.ts: the service worker, bundled by Serwist at build time (serwist/[path]/route.ts) and served as /serwist/sw.js.

// It precaches the build's static files and the /app and /display shells, and serves a shell when a page can't be
// fetched; Lantern's own photos are kept once fetched, and a display's clips answered from the copies it keeps;
// everything else, the API included, goes to the network untouched (offline, the screens show the query cache they
// saved in IndexedDB, lib/offline-cache.ts). It also shows Web Push notifications, and opens their page when tapped.

import {
  CacheFirst,
  ExpirationPlugin,
  NetworkOnly,
  RangeRequestsPlugin,
  Serwist,
  type PrecacheEntry,
} from "serwist";
import { MEDIA_CACHE } from "../lib/kept-media";
import { keepShownMedia, mediaRuleFor } from "../lib/media-routes";
import { notificationFor, tabFor } from "../lib/push-worker";

/** The parts of a push event used here. */
interface PushEventLike {
  readonly data: { text(): string } | null;
  waitUntil(promise: Promise<unknown>): void;
}

/** The parts of a notification click used here. */
interface NotificationClickLike {
  readonly notification: { readonly data: unknown; close(): void };
  waitUntil(promise: Promise<unknown>): void;
}

/** An open Lantern tab, as the service worker sees it. */
interface WindowClientLike {
  readonly url: string;
  focus(): Promise<unknown>;
  navigate(url: string): Promise<unknown>;
}

// Serwist replaces __SW_MANIFEST with the precache list when it bundles this file. Declared locally rather than with
// the webworker lib, which conflicts with the DOM lib the rest of the app compiles against; so are the parts of the
// worker's global that notifications use.
declare const self: {
  readonly __SW_MANIFEST: (PrecacheEntry | string)[] | undefined;
  readonly location: { readonly origin: string };
  readonly registration: {
    showNotification(title: string, options: NotificationOptions): Promise<void>;
  };
  readonly clients: {
    matchAll(options: {
      type: "window";
      includeUncontrolled: boolean;
    }): Promise<WindowClientLike[]>;
    openWindow(url: string): Promise<unknown>;
  };
  addEventListener(type: "push", listener: (event: PushEventLike) => void): void;
  addEventListener(
    type: "notificationclick",
    listener: (event: NotificationClickLike) => void,
  ): void;
};

/** Where each surface's shell is precached. A query string the pages ignore, so online navigations never match it. */
const SHELLS = [
  { prefix: "/app", url: "/app?offline-shell" },
  { prefix: "/display", url: "/display?offline-shell" },
] as const;

const serwist = new Serwist({
  precacheEntries: self.__SW_MANIFEST,
  // A new build takes over at once: its precache matches the server it came from.
  skipWaiting: true,
  clientsClaim: true,
  navigationPreload: false,
  // Pages always come from the network while it answers, so a signed-out visit still reaches the server's redirect
  // and a new build's HTML is never hidden behind a cached one; the shells are only for when it doesn't answer.
  runtimeCaching: [
    { matcher: ({ request }) => request.mode === "navigate", handler: new NetworkOnly() },
    // A media key always names the same picture, so a kept copy is never stale; offline, recipes keep their photos.
    // Cleared with the offline cache at sign-out, since Cache Storage is the origin's, not the person's.
    {
      matcher: ({ request }) => mediaRuleFor(request) === "app-still",
      handler: new CacheFirst({
        cacheName: MEDIA_CACHE,
        plugins: [new ExpirationPlugin({ maxEntries: 200, maxAgeSeconds: 30 * 24 * 60 * 60 })],
      }),
    },
    // A display keeps far more, by size rather than number, and for as long as it's shown (DSP-8, lib/kept-media.ts).
    // no-store, so the browser's own cache holds no second copy that unpairing couldn't erase.
    {
      matcher: ({ request }) => mediaRuleFor(request) === "display-still",
      handler: new CacheFirst({
        cacheName: MEDIA_CACHE,
        matchOptions: { ignoreVary: true },
        fetchOptions: { cache: "no-store" },
        plugins: [keepShownMedia()],
      }),
    },
    // A video element asks for a clip in ranges, which the range plugin cuts from the whole file when it's kept.
    // NOTE: no fetchOptions. Any option makes the browser build the request again without its Range header, and Safari
    // won't play a clip that isn't kept when the server sends it whole.
    {
      matcher: ({ request }) => mediaRuleFor(request) === "display-clip",
      handler: new CacheFirst({
        cacheName: MEDIA_CACHE,
        matchOptions: { ignoreVary: true },
        plugins: [keepShownMedia(), new RangeRequestsPlugin()],
      }),
    },
  ],
  fallbacks: {
    entries: SHELLS.map((shell) => ({
      url: shell.url,
      matcher: ({ request }) => {
        if (request.destination !== "document") return false;
        const { pathname } = new URL(request.url);
        return pathname === shell.prefix || pathname.startsWith(`${shell.prefix}/`);
      },
    })),
  },
});

serwist.addEventListeners();

// Web Push (APP-4): every push shows its notification, as `userVisibleOnly` promises the browser, even one whose
// payload can't be read (docs/integrations/web-push.md).
self.addEventListener("push", (event) => {
  const shown = notificationFor(event.data?.text() ?? null);
  event.waitUntil(
    self.registration.showNotification(shown.title, {
      body: shown.body,
      tag: shown.tag,
      icon: "/icons/icon-192.png",
      data: { path: shown.path },
    }),
  );
});

// A tap takes an open Lantern tab on that surface to the notification's page, or opens one there.
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const { path } = notificationFor(JSON.stringify(event.notification.data));
  const url = new URL(path, self.location.origin).href;
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(async (tabs) => {
      const tab = tabFor(tabs, path, self.location.origin);
      if (tab === undefined) {
        await self.clients.openWindow(url);
        return;
      }
      await tab.focus();
      // A tab the service worker doesn't control yet can't be navigated; a new one opens instead.
      await tab.navigate(url).catch(() => self.clients.openWindow(url));
    }),
  );
});
