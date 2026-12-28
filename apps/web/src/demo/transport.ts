// transport.ts: the page's side of the demo: waits for the server's worker, and sends the app's requests for the
// demo's address to it instead of the network, each response's body arriving in chunks as the worker reads it.

import type {
  DemoPort,
  FromWorker,
  MediaAnswer,
  MediaQuestion,
  RequestMessage,
  ToWorker,
} from "./protocol";

/** The booted demo, as the page talks to it. */
export interface DemoConnection {
  /** The demo's admin's app token, for the app's host. */
  readonly token: string;
  /** The demo's wall display's token, for the display's host. */
  readonly displayToken: string;
  /**
   * Sends a request to the server in the worker.
   *
   * @param request - The request.
   * @returns The server's response, its body streaming in.
   */
  fetch(request: Request): Promise<Response>;
}

/** Statuses whose responses can't have a body. */
const BODYLESS = new Set([101, 204, 205, 304]);

/** A request on its way: its caller, then its body's stream once the response starts. */
interface Pending {
  readonly answer: (response: Response) => void;
  /** Stops listening for the request's abort, once it ends another way. */
  readonly forget: () => void;
  body?: ReadableStreamDefaultController<Uint8Array>;
}

/**
 * Why a request was aborted, as `fetch` would fail with it: the signal's own reason, an `AbortError` unless the caller
 * gave another, or an `AbortError` in place of a reason that isn't an Error.
 *
 * @param signal - The request's aborted signal.
 * @returns The error to reject the request or error its body with.
 */
function abortReason(signal: AbortSignal): Error {
  return signal.reason instanceof Error
    ? signal.reason
    : new DOMException("The request was aborted.", "AbortError");
}

/**
 * Waits for the demo's server to boot in its worker, which it does as the worker starts.
 *
 * @param worker - The worker, or a MessagePort in tests.
 * @returns The connection.
 * @throws Error with the worker's reason when the server can't boot, or when its script fails to load.
 * Side effects: listens to the worker for good.
 */
export function connectDemo(worker: DemoPort<ToWorker, FromWorker>): Promise<DemoConnection> {
  const pending = new Map<number, Pending>();
  let next = 0;
  /**
   * Ends a request on the page: no message for it is handled after this, and its abort no longer matters.
   *
   * @param id - The request's id.
   * @returns The request, unless it had already ended.
   */
  const settle = (id: number): Pending | undefined => {
    const request = pending.get(id);
    pending.delete(id);
    request?.forget();
    return request;
  };
  return new Promise((resolve, reject) => {
    worker.addEventListener("error", () => {
      reject(new Error("The demo's server couldn't load."));
    });
    worker.addEventListener("message", (event) => {
      const message = event.data;
      switch (message.type) {
        case "failed":
          reject(new Error(message.message));
          return;
        case "ready":
          resolve({ token: message.token, displayToken: message.displayToken, fetch: send });
          return;
        case "response": {
          const request = pending.get(message.id);
          if (request === undefined) return;
          const body = BODYLESS.has(message.status)
            ? null
            : new ReadableStream<Uint8Array>({
                start(controller) {
                  request.body = controller;
                },
                // The page stopped reading, such as the app closing its change stream: the worker stops too.
                cancel() {
                  settle(message.id);
                  worker.postMessage({ type: "cancel", id: message.id });
                },
              });
          request.answer(new Response(body, { status: message.status, headers: message.headers }));
          return;
        }
        case "chunk":
          pending.get(message.id)?.body?.enqueue(new Uint8Array(message.bytes));
          return;
        case "end":
          settle(message.id)?.body?.close();
      }
    });
  });

  /**
   * Posts a request to the worker, and honours its abort signal as `fetch` does: aborted before the response, the
   * promise rejects with the signal's reason; after it, the body errors with that reason.
   *
   * @param request - The request.
   * @returns The response, once its status and headers arrive.
   * @throws The signal's reason, an `AbortError` by default, when the request is aborted before its response.
   * Side effects: posts the request to the worker, and a cancel when it's aborted.
   */
  async function send(request: Request): Promise<Response> {
    const { signal } = request;
    signal.throwIfAborted();
    next += 1;
    const id = next;
    const body =
      request.method === "GET" || request.method === "HEAD" ? null : await request.arrayBuffer();
    // Reading the body took a turn, in which the caller may have aborted.
    signal.throwIfAborted();
    const outgoing: RequestMessage = {
      type: "request",
      id,
      url: request.url,
      method: request.method,
      headers: [...request.headers],
      body,
    };
    return new Promise((answer, fail) => {
      // Aborting is the only way the app ends some requests: closing the change stream (openFetchEventSource) and the
      // probe after a failed one. Without the cancel, the worker would go on running the stream and posting its chunks
      // for nobody. The port delivers in order, so the worker has the request before its cancel, and keeps a cancel
      // that comes before the response (serve.ts).
      const abort = () => {
        const aborted = settle(id);
        if (aborted === undefined) return;
        worker.postMessage({ type: "cancel", id });
        const reason = abortReason(signal);
        if (aborted.body === undefined) fail(reason);
        else aborted.body.error(reason);
      };
      pending.set(id, {
        answer,
        forget: () => {
          signal.removeEventListener("abort", abort);
        },
      });
      signal.addEventListener("abort", abort);
      worker.postMessage(outgoing, body === null ? [] : [body]);
    });
  }
}

/**
 * Sends the page's requests for an address to the demo instead of the network: the app's `apiFetch` and change stream
 * call the global `fetch` with the host's address.
 *
 * @param baseUrl - The demo's address, such as `https://demo.lanternhome.org/demo-api`.
 * @param connection - The booted demo.
 * Side effects: replaces `window.fetch` for the page's lifetime.
 */
export function routeFetches(baseUrl: string, connection: DemoConnection): void {
  const network = window.fetch.bind(window);
  window.fetch = (input, init) => {
    const url = input instanceof Request ? input.url : String(input);
    if (!url.startsWith(baseUrl)) return network(input, init);
    return connection.fetch(new Request(input, init));
  };
}

/** The page's side of the service worker's channel: `navigator.serviceWorker`, or a stand-in in tests. */
export interface MediaChannel {
  addEventListener(type: "message", listener: (event: MessageEvent<unknown>) => void): void;
}

/**
 * Answers the demo's service worker (media-worker.ts), which forwards what the app's <img> and <video> tags ask of the
 * demo's address: through the server worker, each answer whole.
 *
 * @param channel - `navigator.serviceWorker`.
 * @param connection - The booted demo.
 * Side effects: listens to the service worker for the page's lifetime.
 */
export function relayMedia(channel: MediaChannel, connection: DemoConnection): void {
  channel.addEventListener("message", (event) => {
    const question = event.data as MediaQuestion | null;
    const [reply] = event.ports;
    if (question?.type !== "demo-media" || reply === undefined) return;
    void (async () => {
      const response = await connection.fetch(
        new Request(question.url, { method: question.method, headers: question.headers }),
      );
      const answer: MediaAnswer = {
        status: response.status,
        headers: [...response.headers],
        body: await response.arrayBuffer(),
      };
      reply.postMessage(answer, [answer.body]);
    })();
  });
}
