// serve.ts: the worker's side of the demo: boots the server as the worker starts, then answers the page's requests,
// each response's body streamed in chunks, so the change stream reaches the page as notices arrive.

// It boots without being asked: a message the page posted while the worker's script was still loading could arrive
// before anything listened for it, so the page waits for "ready" instead, and sends requests only after it.

import type { DemoPort, FromWorker, RequestMessage, ToWorker } from "./protocol";
import type { DemoServer } from "./server";

/** A request being answered: the abort its handler sees, and its body's reader once the response starts. */
interface Answering {
  readonly abort: AbortController;
  reader?: ReadableStreamDefaultReader<Uint8Array>;
}

/**
 * Serves the demo's page from a worker: boots the server at once, then answers every request through it, whose own
 * queue keeps them one at a time.
 *
 * @param port - The worker's scope (`self`), or a MessagePort in tests.
 * @param boot - Boots the server (`bootDemoServer` in the bundle, with the worker's origin).
 * Side effects: boots the server, listens on the port, and posts the boot's outcome, each response, and its body's
 * chunks to it.
 */
export function serveDemo(
  port: DemoPort<FromWorker, ToWorker>,
  boot: () => Promise<DemoServer>,
): void {
  const server = boot();
  server.then(
    (running) => {
      port.postMessage({ type: "ready", token: running.token, displayToken: running.displayToken });
    },
    (error: unknown) => {
      port.postMessage({
        type: "failed",
        message: error instanceof Error ? error.message : String(error),
      });
    },
  );
  // The requests not yet answered to their body's end, so the page can cancel one at any point. A cancel can arrive
  // while its request still waits for its turn in the server's queue, before there's a body to cancel; it's kept as
  // the aborted signal, which respond checks once the response exists. A request always arrives before its cancel,
  // since a port delivers in order, so a cancel for an id not here is for a request already answered.
  const answering = new Map<number, Answering>();
  port.addEventListener("message", (event) => {
    const message = event.data;
    if (message.type === "cancel") {
      const request = answering.get(message.id);
      // As a server's runtime does when its client goes away: the handler's request is aborted (the change stream
      // unsubscribes and stops its timers) and its body is cancelled.
      request?.abort.abort();
      void request?.reader?.cancel();
      return;
    }
    const request: Answering = { abort: new AbortController() };
    answering.set(message.id, request);
    void respond(port, server, message, request.abort.signal, (reader) => {
      request.reader = reader;
    }).finally(() => {
      answering.delete(message.id);
    });
  });
}

/**
 * Answers one request: its status and headers, then its body's chunks as the body yields them, then the end. A server
 * that throws answers 500. A request the page cancelled before its response posts nothing, and its body is cancelled
 * unread.
 *
 * @param port - Where to post.
 * @param server - The booting or booted server.
 * @param message - The page's request.
 * @param signal - Aborted by a cancel from the page; the handler's request carries it.
 * @param keepReader - Keeps the body's reader, so a cancel from the page can stop it.
 * @returns Once the body is read to its end, or cancelled.
 */
async function respond(
  port: DemoPort<FromWorker, ToWorker>,
  server: Promise<DemoServer>,
  message: RequestMessage,
  signal: AbortSignal,
  keepReader: (reader: ReadableStreamDefaultReader<Uint8Array>) => void,
): Promise<void> {
  const { id } = message;
  // NOTE: read through a call, since a cancel sets it between awaits, where TypeScript would take a checked value as
  // still holding.
  const cancelled = () => signal.aborted;
  let response: Response;
  try {
    response = await (
      await server
    ).handle(
      new Request(message.url, {
        method: message.method,
        headers: message.headers,
        body: message.body,
        signal,
      }),
    );
  } catch {
    response = new Response(null, { status: 500 });
  }
  if (cancelled()) {
    // The page has forgotten the request, so nothing is posted, and the body, such as a change stream, stops here.
    await response.body?.cancel().catch(() => undefined);
    return;
  }
  port.postMessage({
    type: "response",
    id,
    status: response.status,
    headers: [...response.headers],
  });
  const reader = response.body?.getReader();
  if (reader !== undefined) {
    // Kept in the same turn as the response is posted, so no cancel the page sends after it can come before.
    keepReader(reader);
    try {
      // A cancel stops the reading at once: aborting may have closed the body with chunks still queued in it.
      for (let next = await reader.read(); !next.done && !cancelled(); next = await reader.read()) {
        const bytes = next.value.slice().buffer;
        port.postMessage({ type: "chunk", id, bytes }, [bytes]);
      }
    } catch {
      // A body that fails part way ends where it failed.
    }
  }
  // A cancelled request's id is no longer the page's, so its end isn't posted either.
  if (!cancelled()) port.postMessage({ type: "end", id });
}
