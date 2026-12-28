// media-worker.ts: the demo's service worker, served as /demo-sw.js: it forwards what the app's <img> and <video> tags
// ask of the demo's address to the page, which asks the demo's server worker (relayMedia in transport.ts).

// A tag's request never goes through the page's fetch, so without this the photos would go to the network, where
// nothing answers. Everything else passes untouched. Declared locally, as the app's own service worker is (app/sw.ts),
// since the webworker lib conflicts with the DOM lib the rest of the app compiles against.

import type { MediaAnswer, MediaQuestion } from "./protocol";

/** The parts of a fetch event used here. */
interface FetchEventLike {
  readonly request: Request;
  readonly clientId: string;
  respondWith(response: Promise<Response>): void;
}

/** The parts of an install or activate event used here. */
interface LifecycleEventLike {
  waitUntil(promise: Promise<unknown>): void;
}

/** A page, as the service worker sees it. */
interface ClientLike {
  postMessage(message: MediaQuestion, transfer: Transferable[]): void;
}

declare const self: {
  readonly clients: {
    get(id: string): Promise<ClientLike | undefined>;
    matchAll(options: { type: "window" }): Promise<readonly ClientLike[]>;
    claim(): Promise<void>;
  };
  skipWaiting(): Promise<void>;
  addEventListener(
    type: "install" | "activate",
    listener: (event: LifecycleEventLike) => void,
  ): void;
  addEventListener(type: "fetch", listener: (event: FetchEventLike) => void): void;
};

/** The demo's address, as DemoApp names it. */
const API_PATH = "/demo-api/";

// Take over the page at once, without a reload, so the first photos already come through here.
self.addEventListener("install", (event) => {
  event.waitUntil(self.skipWaiting());
});
self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("fetch", (event) => {
  if (!new URL(event.request.url).pathname.startsWith(API_PATH)) return;
  event.respondWith(forward(event));
});

/**
 * Asks the page that made a request to answer it through the demo's server worker.
 *
 * @param event - The fetch event.
 * @returns The page's answer, or 503 when no page can answer.
 */
async function forward(event: FetchEventLike): Promise<Response> {
  const page =
    (await self.clients.get(event.clientId)) ??
    (await self.clients.matchAll({ type: "window" }))[0];
  if (page === undefined) return new Response(null, { status: 503 });
  const { port1, port2 } = new MessageChannel();
  const answer = new Promise<MediaAnswer>((resolve) => {
    port1.onmessage = (message: MessageEvent<MediaAnswer>) => {
      resolve(message.data);
    };
  });
  const { request } = event;
  page.postMessage(
    { type: "demo-media", url: request.url, method: request.method, headers: [...request.headers] },
    [port2],
  );
  const { status, headers, body } = await answer;
  return new Response(status === 204 || status === 304 ? null : body, { status, headers });
}
