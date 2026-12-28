// fetch-event-source.ts: a server-sent event stream read with fetch, for the mobile app's bundle, whose requests carry
// a bearer token that EventSource can't send.

// It reads the same stream as EventSource would (the WHATWG event-stream format: `event:` and `data:` lines, a blank
// line ending each event) and offers the part of EventSource's interface the change stream uses: a listener per event
// name, `error` once when the connection fails or ends, and `close()`. It never reconnects itself; the change stream's
// backoff does, as it does for EventSource.

/** What the change stream needs of a stream: EventSource's listeners and `close()`. */
export interface EventStream {
  addEventListener(type: string, listener: (event: MessageEvent<string>) => void): void;
  close(): void;
}

/**
 * Splits text into events and hands each one on.
 *
 * @param buffer - The text not yet ended by a blank line.
 * @param emit - Called with each complete event's name (`message` when it has none) and data.
 * @returns What is left over: an event still arriving.
 */
export function readEvents(buffer: string, emit: (type: string, data: string) => void): string {
  const blocks = buffer.replaceAll("\r\n", "\n").split("\n\n");
  const rest = blocks.pop() ?? "";
  for (const block of blocks) {
    let type = "message";
    const data: string[] = [];
    for (const line of block.split("\n")) {
      // A line starting with a colon is a comment, such as the stream's heartbeat.
      if (line === "" || line.startsWith(":")) continue;
      const colon = line.indexOf(":");
      const field = colon === -1 ? line : line.slice(0, colon);
      const value = colon === -1 ? "" : line.slice(colon + 1).replace(/^ /, "");
      if (field === "event") type = value;
      else if (field === "data") data.push(value);
    }
    if (data.length > 0) emit(type, data.join("\n"));
  }
  return rest;
}

/**
 * Opens a stream with fetch.
 *
 * @param url - The stream's address.
 * @param headers - Sent with the request: the app's `Authorization`.
 * @returns The stream, already connecting.
 * Side effects: one long-lived request, without cookies, aborted by `close()`.
 */
export function openFetchEventSource(url: string, headers: Record<string, string>): EventStream {
  const listeners = new Map<string, ((event: MessageEvent<string>) => void)[]>();
  const controller = new AbortController();
  let closed = false;
  const dispatch = (type: string, data: string) => {
    if (closed) return;
    for (const listener of listeners.get(type) ?? []) {
      listener(new MessageEvent(type, { data }));
    }
  };
  const fail = () => {
    if (closed) return;
    dispatch("error", "");
    closed = true;
  };
  void (async () => {
    try {
      const response = await fetch(url, {
        headers: { Accept: "text/event-stream", ...headers },
        credentials: "omit",
        cache: "no-store",
        signal: controller.signal,
      });
      if (!response.ok || response.body === null) {
        fail();
        return;
      }
      const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
      let buffer = "";
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer = readEvents(buffer + value, dispatch);
      }
      // The server ended the stream: as EventSource would, that's an error, and the backoff reconnects.
      fail();
    } catch {
      fail();
    }
  })();
  return {
    addEventListener(type, listener) {
      listeners.set(type, [...(listeners.get(type) ?? []), listener]);
    },
    close() {
      closed = true;
      controller.abort();
    },
  };
}
