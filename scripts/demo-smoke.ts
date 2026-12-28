// demo-smoke.ts: runs the built demo's server worker under Bun as the page does, booted and asked through the page's
// transport. `bun run demo:smoke` in apps/web, after build:demo.

// The worker is apps/web/dist/demo/demo-server/server.js, started as a module worker without Node's globals.

import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const ORIGIN = "https://demo.test";
const SERVER = new URL("../apps/web/dist/demo/demo-server/server.js", import.meta.url);
/** The visitor's zone, which the page names in the worker's address and the server seeds the household in. */
const VISITOR_ZONE = "Asia/Tokyo";

// A browser's worker has no Buffer, process, or require, nor SharedArrayBuffer on a page that isn't cross-origin
// isolated, as the demo's isn't; the wrapper takes them away before the server loads, so code that leans on them fails
// here. Bun's workers have no location either, so the wrapper gives it the address the page would: the page's origin,
// and the visitor's zone in the query (demo-app.tsx).
const dir = mkdtempSync(join(tmpdir(), "lantern-demo-smoke-"));
const wrapper = join(dir, "worker.mjs");
const address = new URL("/demo-server/server.js", ORIGIN);
address.searchParams.set("timeZone", VISITOR_ZONE);
const workerLocation = JSON.stringify({ origin: address.origin, search: address.search });
writeFileSync(
  wrapper,
  `for (const name of ["Buffer", "process", "require", "module", "__dirname", "__filename", "SharedArrayBuffer"]) Reflect.deleteProperty(globalThis, name);\nglobalThis.location = ${workerLocation};\nawait import(${JSON.stringify(SERVER.href)});\n`,
);

/** A module worker as Bun has them, which the repository's Node types don't declare. */
interface ModuleWorker {
  terminate(): void;
}
const { Worker } = globalThis as unknown as {
  Worker: new (url: string, options: { type: "module" }) => ModuleWorker;
};

/** The page's transport, loaded at run time: it's browser code, typed against the DOM in apps/web. */
const { connectDemo } = (await import(
  new URL("../apps/web/src/demo/transport.ts", import.meta.url).href
)) as {
  connectDemo: (worker: ModuleWorker) => Promise<{
    token: string;
    fetch: (request: Request) => Promise<Response>;
  }>;
};

const started = performance.now();
const worker = new Worker(pathToFileURL(wrapper).href, { type: "module" });
const connection = await connectDemo(worker);
console.log(`booted in ${String(Math.round(performance.now() - started))} ms`);

/**
 * Sends a request as the app does, and prints its status and time.
 *
 * @param method - The method.
 * @param path - The path after the demo's address, such as `/api/v1/me`.
 * @param body - A JSON body, for a write.
 * @returns The response.
 */
async function call(method: string, path: string, body?: unknown): Promise<Response> {
  const headers: Record<string, string> = { authorization: `Bearer ${connection.token}` };
  if (body !== undefined) {
    headers["content-type"] = "application/json";
    headers["idempotency-key"] = crypto.randomUUID();
  }
  const start = performance.now();
  const response = await connection.fetch(
    new Request(`${ORIGIN}/demo-api${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
  );
  console.log(method, path, response.status, `${String(Math.round(performance.now() - start))} ms`);
  if (!response.ok) console.log(await response.clone().text());
  return response;
}

await call("GET", "/api/v1/me");
const household = (await (await call("GET", "/api/v1/household")).json()) as { timezone: string };
if (household.timezone !== VISITOR_ZONE) {
  console.error(`The household is in ${household.timezone}, not the visitor's ${VISITOR_ZONE}.`);
  process.exitCode = 1;
}
const lists = (await (await call("GET", "/api/v1/lists")).json()) as {
  id: string;
  isDefaultGrocery: boolean;
}[];
const grocery = lists.find((list) => list.isDefaultGrocery);
await call("POST", `/api/v1/lists/${grocery?.id ?? ""}/items`, { text: "Oat milk" });
await call("GET", "/api/v1/events?start=2026-01-01T00:00:00Z&end=2027-01-01T00:00:00Z");
const photos = (await (await call("GET", "/api/v1/photos")).json()) as {
  photos: { thumbUrl: string }[];
};
const thumb = photos.photos[0]?.thumbUrl;
if (thumb !== undefined) {
  const { ticket } = (await (await call("POST", "/api/v1/me/media-ticket", {})).json()) as {
    ticket: string;
  };
  const media = await call("GET", `${thumb}?ticket=${encodeURIComponent(ticket)}`);
  console.log(
    "  ",
    media.headers.get("content-type"),
    (await media.arrayBuffer()).byteLength,
    "bytes",
  );
}
await call("PUT", "/api/v1/me/password", { current: "x", password: "y" });

worker.terminate();
rmSync(dir, { recursive: true, force: true });
