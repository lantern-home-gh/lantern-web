// protocol.ts: the messages between the demo's page and its server's worker (transport.ts and serve.ts).

/**
 * The query parameter of the worker's address that names the visitor's time zone, which the server seeds the demo
 * household in. It rides on the address because the worker boots before it reads any message (serve.ts).
 */
export const TIME_ZONE_PARAM = "timeZone";

/** A request's or response's headers, as pairs, since a Headers object can't be posted. */
export type HeaderPairs = [string, string][];

/** Page to worker: one request for the server. */
export interface RequestMessage {
  readonly type: "request";
  readonly id: number;
  readonly url: string;
  readonly method: string;
  readonly headers: HeaderPairs;
  readonly body: ArrayBuffer | null;
}

/**
 * Page to worker: the page no longer wants a response, because its request was aborted (before the response or during
 * its body) or the page stopped reading the body, such as a change stream it closed.
 */
export interface CancelMessage {
  readonly type: "cancel";
  readonly id: number;
}

/** What the page posts: the worker boots by itself, so requests, and cancels of their bodies. */
export type ToWorker = RequestMessage | CancelMessage;

/** Worker to page: the server is up, signed in as the demo's admin with this token, with its display's token. */
export interface ReadyMessage {
  readonly type: "ready";
  readonly token: string;
  readonly displayToken: string;
}

/** Worker to page: the server couldn't boot. */
export interface FailedMessage {
  readonly type: "failed";
  readonly message: string;
}

/** Worker to page: a response's status and headers; its body follows as chunks, then an end. */
export interface ResponseMessage {
  readonly type: "response";
  readonly id: number;
  readonly status: number;
  readonly headers: HeaderPairs;
}

/** Worker to page: the next bytes of a response's body. A change stream sends them as notices arrive. */
export interface ChunkMessage {
  readonly type: "chunk";
  readonly id: number;
  readonly bytes: ArrayBuffer;
}

/** Worker to page: a response's body is complete. */
export interface EndMessage {
  readonly type: "end";
  readonly id: number;
}

/** What the worker posts. */
export type FromWorker = ReadyMessage | FailedMessage | ResponseMessage | ChunkMessage | EndMessage;

/** Either end of the channel: the worker's own scope, a Worker on the page, or a MessagePort in tests. */
export interface DemoPort<Out, In> {
  postMessage(message: Out, transfer?: Transferable[]): void;
  addEventListener(type: "message", listener: (event: MessageEvent<In>) => void): void;
  /** A Worker's script that fails to load or throws; a MessagePort never fires it. */
  addEventListener(type: "error", listener: (event: Event) => void): void;
}

/** Service worker to page: a tag's request for the demo's address, answered on the port posted with it. */
export interface MediaQuestion {
  readonly type: "demo-media";
  readonly url: string;
  readonly method: string;
  readonly headers: HeaderPairs;
}

/** Page to service worker: the demo's whole response to a tag's request. */
export interface MediaAnswer {
  readonly status: number;
  readonly headers: HeaderPairs;
  readonly body: ArrayBuffer;
}
