// local-origin.ts: a reverse proxy in the test process that gives the browser a localhost origin for the app.

// The test stack serves the app at http://web:3000, which isn't a secure context, so the browser has no service workers
// there; localhost always is. Playwright's exposeNetwork routes the browser's localhost traffic to this process
// (playwright.config.ts). Stopping the proxy is the server going away, from the browser's side.

import http from "node:http";
import type { AddressInfo, Socket } from "node:net";

export interface LocalOrigin {
  /** The app's address as the browser sees it, such as http://localhost:41234. */
  readonly url: string;
  /** Stops answering: open connections are cut and new ones refused. */
  stop(): Promise<void>;
  /**
   * Takes the server out of reach, or brings it back, without closing the proxy: while unreachable, open connections
   * are cut and new ones dropped as they arrive, as when the server or the network to it is down.
   */
  setReachable(reachable: boolean): void;
  /**
   * Answers the next writes (requests other than GET and HEAD) with an error of its own, as a server that fails would,
   * without passing them on.
   *
   * @param status - Such as 503.
   * @param count - How many writes to answer so.
   */
  failNext(status: number, count: number): void;
  /**
   * Holds writes, or lets them go: while held, a write is neither passed on nor answered, so the browser's request
   * stays in flight until the page goes or the writes are let go.
   */
  holdWrites(hold: boolean): void;
  /**
   * What happened to each write so far, in order: held, dropped when let go, or passed on with the server's status,
   * such as `POST /api/v1/events -> 201`. For a test's failure message (#1513).
   */
  writes(): readonly string[];
}

/**
 * Starts the proxy in front of the app.
 *
 * The app checks a mutation's Origin against its own address and builds absolute redirects from the Host header, so
 * the proxy presents requests as if they came to the app's real address, and maps redirects back to localhost.
 *
 * @param target - The app's real address (the E2E base URL).
 * @returns The proxy.
 */
export async function startLocalOrigin(target: string): Promise<LocalOrigin> {
  const upstream = new URL(target);
  const sockets = new Set<Socket>();
  let local = "";
  let reachable = true;
  let failing: { status: number; left: number } | null = null;
  let holding = false;
  const held: (() => void)[] = [];
  const writeLog: string[] = [];
  const server = http.createServer((request, response) => {
    const write = request.method !== "GET" && request.method !== "HEAD";
    if (write && failing !== null && failing.left > 0) {
      failing.left -= 1;
      request.resume();
      response.writeHead(failing.status, { "Content-Type": "application/problem+json" });
      response.end(
        JSON.stringify({ type: "about:blank", title: "Failed", status: failing.status }),
      );
      return;
    }
    if (write && holding) {
      writeLog.push(`held ${request.method ?? ""} ${request.url ?? ""}`);
      held.push(() => {
        writeLog.push(`dropped ${request.method ?? ""} ${request.url ?? ""}`);
        response.destroy();
      });
      return;
    }
    const headers = { ...request.headers, host: upstream.host };
    if (typeof headers.origin === "string") headers.origin = upstream.origin;
    if (typeof headers.referer === "string") {
      headers.referer = headers.referer.replace(local, upstream.origin);
    }
    const proxied = http.request(
      {
        hostname: upstream.hostname,
        port: upstream.port,
        path: request.url,
        method: request.method,
        headers,
      },
      (answer) => {
        const out = { ...answer.headers };
        if (typeof out.location === "string") {
          out.location = out.location.replace(upstream.origin, local);
        }
        if (write) {
          writeLog.push(
            `${request.method ?? ""} ${request.url ?? ""} -> ${String(answer.statusCode)}`,
          );
        }
        response.writeHead(answer.statusCode ?? 502, out);
        answer.pipe(response);
      },
    );
    proxied.on("error", () => {
      if (!response.headersSent) response.writeHead(502);
      response.end();
    });
    request.pipe(proxied);
  });
  server.on("connection", (socket) => {
    if (!reachable) {
      socket.destroy();
      return;
    }
    sockets.add(socket);
    socket.on("close", () => sockets.delete(socket));
  });
  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });
  local = `http://localhost:${String((server.address() as AddressInfo).port)}`;
  return {
    url: local,
    stop: () =>
      new Promise<void>((resolve) => {
        for (const socket of sockets) socket.destroy();
        server.close(() => {
          resolve();
        });
      }),
    setReachable: (next) => {
      reachable = next;
      if (!next) for (const socket of sockets) socket.destroy();
    },
    failNext: (status, count) => {
      failing = { status, left: count };
    },
    holdWrites: (hold) => {
      holding = hold;
      // Writes let go are cut, as a dropped connection would be; the browser has moved on from them by then.
      if (!hold) for (const release of held.splice(0)) release();
    },
    writes: () => [...writeLog],
  };
}
