// test-support.ts: a fake Umami and a fake GlitchTip for the reports' tests: one server on 127.0.0.1 that records
// every request whole (its path, every header, and its body) and answers each with the status it's given.

import http from "node:http";
import type { AddressInfo } from "node:net";

/** One request the fake received. */
export interface RecordedRequest {
  readonly method: string;
  readonly path: string;
  readonly headers: Readonly<Record<string, string>>;
  readonly body: string;
}

/** A running fake. */
export interface ReportsFake {
  /** Its origin, such as `http://127.0.0.1:43210`. */
  readonly origin: string;
  /** Every request so far, in order. */
  readonly requests: RecordedRequest[];
  /** Sets the status the fake answers with from now on. */
  answer(status: number): void;
  /** Stops the server. */
  close(): Promise<void>;
}

/**
 * Starts a fake on a free port of 127.0.0.1, answering 200 until told otherwise.
 *
 * @returns The fake.
 * Side effects: listens on a port until closed.
 */
export async function serveReportsFake(): Promise<ReportsFake> {
  const requests: RecordedRequest[] = [];
  let status = 200;
  const server = http.createServer((incoming, outgoing) => {
    const chunks: Buffer[] = [];
    incoming.on("data", (chunk: Buffer) => chunks.push(chunk));
    incoming.on("end", () => {
      const headers: Record<string, string> = {};
      for (const [name, value] of Object.entries(incoming.headers)) {
        if (value !== undefined) headers[name] = [value].flat().join(", ");
      }
      requests.push({
        method: incoming.method ?? "GET",
        path: incoming.url ?? "/",
        headers,
        body: Buffer.concat(chunks).toString("utf8"),
      });
      outgoing.writeHead(status, { "content-type": "application/json" });
      outgoing.end("{}");
    });
  });
  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });
  const { port } = server.address() as AddressInfo;
  return {
    origin: `http://127.0.0.1:${String(port)}`,
    requests,
    answer: (next) => {
      status = next;
    },
    close: () =>
      new Promise((resolve) => {
        server.close(() => {
          resolve();
        });
      }),
  };
}
