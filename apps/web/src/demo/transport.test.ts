// transport.test.ts: the page and the demo's worker talking over a MessageChannel, as over a Worker: the boot, a
// request and its response, a failed boot, aborts, and the page's fetches for the demo's address going to the worker.

import { afterEach, describe, expect, it } from "vitest";
import type { DemoPort, FromWorker, ToWorker, MediaAnswer } from "./protocol";
import { serveDemo } from "./serve";
import type { DemoServer } from "./server";
import { connectDemo, relayMedia, routeFetches, type DemoConnection } from "./transport";

/** Every message on a channel: what reached the worker, and what it posted. */
interface Traffic {
  readonly received: ToWorker[];
  readonly posted: FromWorker[];
}

/**
 * A channel with the worker's side served, as a Worker would be.
 *
 * @param boot - The server's boot.
 * @param traffic - Where to record the messages each way, when a test looks at them.
 * @returns The page's end.
 */
function channel(
  boot: () => Promise<DemoServer>,
  traffic?: Traffic,
): DemoPort<ToWorker, FromWorker> {
  const { port1, port2 } = new MessageChannel();
  serveDemo(port1, boot);
  if (traffic !== undefined) {
    port1.addEventListener("message", (event: MessageEvent<ToWorker>) => {
      traffic.received.push(event.data);
    });
    port2.addEventListener("message", (event: MessageEvent<FromWorker>) => {
      traffic.posted.push(event.data);
    });
  }
  // A MessagePort, unlike a Worker, delivers to its listeners only once started.
  port1.start();
  port2.start();
  return port2;
}

/**
 * Lets the messages already posted arrive, so a test can say none came after.
 *
 * @returns After a few macrotasks.
 */
function quiet(): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, 20);
  });
}

/**
 * The types of the worker's messages about requests, in order.
 *
 * @param traffic - The channel's messages.
 * @returns Each request message's type.
 */
function requestMessages(traffic: Traffic): string[] {
  return traffic.posted.filter((message) => "id" in message).map((message) => message.type);
}

/** A server that echoes each request's method, path, and body, with the app's token. */
const echo: DemoServer = {
  token: "lantern_app_demo",
  displayToken: "display-demo",
  async handle(request) {
    const body = await request.text();
    return Response.json(
      {
        method: request.method,
        path: new URL(request.url).pathname,
        body,
        auth: request.headers.get("authorization"),
      },
      { status: request.method === "POST" ? 201 : 200 },
    );
  },
};

describe("the demo's transport", () => {
  it("SITE-6: boots, then sends a request and returns the server's response", async () => {
    const connection = await connectDemo(channel(() => Promise.resolve(echo)));
    expect(connection.token).toBe("lantern_app_demo");
    const response = await connection.fetch(
      new Request("https://demo.test/demo-api/api/v1/lists/l1/items", {
        method: "POST",
        headers: { authorization: "Bearer lantern_app_demo" },
        body: JSON.stringify({ text: "Oat milk" }),
      }),
    );
    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({
      method: "POST",
      path: "/demo-api/api/v1/lists/l1/items",
      body: '{"text":"Oat milk"}',
      auth: "Bearer lantern_app_demo",
    });
  });

  // Requests overlap on the page (TanStack Query fetches several at once); each answer must reach its own caller.
  it("matches overlapping requests to their responses", async () => {
    const connection = await connectDemo(channel(() => Promise.resolve(echo)));
    const paths = ["a", "b", "c"].map((name) => `https://demo.test/demo-api/api/v1/${name}`);
    const answers = await Promise.all(paths.map((url) => connection.fetch(new Request(url))));
    const bodies = (await Promise.all(answers.map((answer) => answer.json()))) as {
      path: string;
    }[];
    expect(bodies.map((body) => body.path)).toEqual([
      "/demo-api/api/v1/a",
      "/demo-api/api/v1/b",
      "/demo-api/api/v1/c",
    ]);
  });

  it("says why when the server can't boot", async () => {
    await expect(
      connectDemo(channel(() => Promise.reject(new Error("no WebAssembly")))),
    ).rejects.toThrow("no WebAssembly");
  });

  it("answers 500 when the server throws, and an empty 204", async () => {
    const connection = await connectDemo(
      channel(() =>
        Promise.resolve({
          token: "t",
          displayToken: "d",
          handle: (request: Request) =>
            request.method === "DELETE"
              ? Promise.resolve(new Response(null, { status: 204 }))
              : Promise.reject(new Error("broken")),
        }),
      ),
    );
    expect(
      (await connection.fetch(new Request("https://demo.test/demo-api/api/v1/x"))).status,
    ).toBe(500);
    const deleted = await connection.fetch(
      new Request("https://demo.test/demo-api/api/v1/x", { method: "DELETE" }),
    );
    expect(deleted.status).toBe(204);
  });
});

describe("streamed bodies", () => {
  // The change stream: its hello arrives before anything else is written, each notice as it comes, and closing it on
  // the page stops the worker reading it.
  it("SITE-6: delivers a body's chunks as the server yields them, and passes a cancel back", async () => {
    let push: ((text: string) => void) | undefined;
    let cancelled = false;
    const connection = await connectDemo(
      channel(() =>
        Promise.resolve({
          token: "t",
          displayToken: "d",
          handle: () => {
            const encoder = new TextEncoder();
            const body = new ReadableStream<Uint8Array>({
              start(controller) {
                push = (text) => {
                  controller.enqueue(encoder.encode(text));
                };
                push("event: hello\n\n");
              },
              cancel() {
                cancelled = true;
              },
            });
            return Promise.resolve(
              new Response(body, { headers: { "content-type": "text/event-stream" } }),
            );
          },
        }),
      ),
    );
    const response = await connection.fetch(
      new Request("https://demo.test/demo-api/api/v1/stream"),
    );
    expect(response.headers.get("content-type")).toBe("text/event-stream");
    const reader = response.body?.getReader();
    const decoder = new TextDecoder();
    const first = await reader?.read();
    expect(decoder.decode(first?.value)).toBe("event: hello\n\n");
    push?.("event: changed\n\n");
    const second = await reader?.read();
    expect(decoder.decode(second?.value)).toBe("event: changed\n\n");
    await reader?.cancel();
    await expect.poll(() => cancelled).toBe(true);
  });

  // The app ends its change stream (openFetchEventSource's close) and the credentials probe only by aborting; the
  // worker once went on running such a stream and posting its chunks for nobody (#1380).
  it("SITE-6: aborting a streamed request posts a cancel, errors its body, and stops the worker sending", async () => {
    const traffic: Traffic = { received: [], posted: [] };
    let handled: Request | undefined;
    let cancelled = false;
    const connection = await connectDemo(
      channel(
        () =>
          Promise.resolve({
            token: "t",
            displayToken: "d",
            handle: (request: Request) => {
              handled = request;
              const body = new ReadableStream<Uint8Array>({
                start(controller) {
                  controller.enqueue(new TextEncoder().encode("event: hello\n\n"));
                },
                cancel() {
                  cancelled = true;
                },
              });
              return Promise.resolve(new Response(body));
            },
          }),
        traffic,
      ),
    );
    const abort = new AbortController();
    const response = await connection.fetch(
      new Request("https://demo.test/demo-api/api/v1/stream", { signal: abort.signal }),
    );
    const reader = response.body?.getReader();
    await reader?.read();
    abort.abort();
    await expect.poll(() => traffic.received.map((message) => message.type)).toContain("cancel");
    await expect(reader?.read()).rejects.toMatchObject({ name: "AbortError" });
    // The worker aborts the handler's request, as a server's runtime does when the client goes away, and cancels the
    // body it was reading.
    await expect.poll(() => handled?.signal.aborted).toBe(true);
    await expect.poll(() => cancelled).toBe(true);
    await quiet();
    expect(requestMessages(traffic)).toEqual(["response", "chunk"]);
  });

  // A cancel can reach the worker while its request still waits its turn in the server's queue, before any body
  // exists; the worker once dropped it and then read the body to its end.
  it("SITE-6: a request aborted before its response rejects, and the worker cancels the body once it exists", async () => {
    const traffic: Traffic = { received: [], posted: [] };
    let handled: Request | undefined;
    let respond: (() => void) | undefined;
    let cancelled = false;
    const connection = await connectDemo(
      channel(
        () =>
          Promise.resolve({
            token: "t",
            displayToken: "d",
            handle: async (request: Request) => {
              handled = request;
              await new Promise<void>((resolve) => {
                respond = resolve;
              });
              const body = new ReadableStream<Uint8Array>({
                start(controller) {
                  controller.enqueue(new TextEncoder().encode("event: hello\n\n"));
                },
                cancel() {
                  cancelled = true;
                },
              });
              return new Response(body);
            },
          }),
        traffic,
      ),
    );
    const abort = new AbortController();
    const fetching = connection.fetch(
      new Request("https://demo.test/demo-api/api/v1/stream", { signal: abort.signal }),
    );
    // Expected before the abort, so its rejection is handled as it happens.
    const refused = expect(fetching).rejects.toMatchObject({ name: "AbortError" });
    await expect.poll(() => respond).toBeDefined();
    abort.abort();
    await expect.poll(() => traffic.received.map((message) => message.type)).toContain("cancel");
    await refused;
    expect(handled?.signal.aborted).toBe(true);
    respond?.();
    await expect.poll(() => cancelled).toBe(true);
    await quiet();
    expect(requestMessages(traffic)).toEqual([]);
  });

  it("rejects a request aborted before it's sent, and sends nothing", async () => {
    const traffic: Traffic = { received: [], posted: [] };
    const connection = await connectDemo(channel(() => Promise.resolve(echo), traffic));
    await expect(
      connection.fetch(
        new Request("https://demo.test/demo-api/api/v1/me", { signal: AbortSignal.abort() }),
      ),
    ).rejects.toMatchObject({ name: "AbortError" });
    await quiet();
    expect(traffic.received).toEqual([]);
  });
});

describe("relayMedia", () => {
  // An <img> asks the service worker, which asks the page on a port of its own; the answer is the demo's, whole.
  it("answers the service worker's question through the demo", async () => {
    let listener: ((event: MessageEvent<unknown>) => void) | undefined;
    const connection = await connectDemo(channel(() => Promise.resolve(echo)));
    relayMedia(
      {
        addEventListener: (_type, handler) => {
          listener = handler;
        },
      },
      connection,
    );
    const { port1, port2 } = new MessageChannel();
    const answer = new Promise<MediaAnswer>((resolve) => {
      port1.onmessage = (event: MessageEvent<MediaAnswer>) => {
        resolve(event.data);
      };
    });
    listener?.(
      new MessageEvent("message", {
        data: {
          type: "demo-media",
          url: "https://demo.test/demo-api/api/v1/media/k.thumb.png",
          method: "GET",
          headers: [],
        },
        ports: [port2],
      }),
    );
    const { status, body } = await answer;
    port1.close();
    expect(status).toBe(200);
    expect(JSON.parse(new TextDecoder().decode(body))).toMatchObject({
      path: "/demo-api/api/v1/media/k.thumb.png",
    });
  });
});

describe("routeFetches", () => {
  const saved = Reflect.get(globalThis, "window") as unknown;
  afterEach(() => {
    Reflect.set(globalThis, "window", saved);
  });

  it("sends the demo's address to the demo and everything else to the network", async () => {
    const network: string[] = [];
    const page = {
      fetch: (input: string) => {
        network.push(input);
        return Promise.resolve(new Response("network"));
      },
    };
    Reflect.set(globalThis, "window", page);
    const demo: string[] = [];
    const connection: DemoConnection = {
      token: "t",
      displayToken: "d",
      fetch: (request) => {
        demo.push(request.url);
        return Promise.resolve(new Response("demo"));
      },
    };
    routeFetches("https://demo.test/demo-api", connection);
    expect(await (await page.fetch("https://demo.test/demo-api/api/v1/me")).text()).toBe("demo");
    expect(await (await page.fetch("https://demo.test/_next/static/chunk.js")).text()).toBe(
      "network",
    );
    expect(demo).toEqual(["https://demo.test/demo-api/api/v1/me"]);
    expect(network).toEqual(["https://demo.test/_next/static/chunk.js"]);
  });
});
