// demo-serve.ts: serves the built demo (apps/web/dist/demo/) at http://localhost:4173, as its host would: files as
// they are, and index.html for any other path. `bun run demo:serve` in apps/web, after build:demo.

// localhost only: the demo's service worker and WebCrypto need a secure context, which plain HTTP has only there.

import { existsSync, readFileSync, statSync } from "node:fs";
import { extname, join, normalize, sep } from "node:path";

const ROOT = new URL("../apps/web/dist/demo/", import.meta.url).pathname;
const PORT = Number(process.env.DEMO_PORT ?? "4173");

/** Content types for the files the build writes. */
const TYPES: Readonly<Record<string, string>> = {
  ".css": "text/css; charset=utf-8",
  ".data": "application/octet-stream",
  ".html": "text/html; charset=utf-8",
  ".ico": "image/x-icon",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json",
  ".map": "application/json",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".txt": "text/plain; charset=utf-8",
  ".wasm": "application/wasm",
  ".woff2": "font/woff2",
};

/** Bun's server, as much of it as this script uses; the repository carries no Bun types (build-demo.ts says why). */
interface BunServe {
  serve(options: { hostname: string; port: number; fetch: (request: Request) => Response }): {
    url: URL;
  };
}

if (!existsSync(join(ROOT, "index.html"))) {
  console.error("No demo built yet: run `bun run build:demo` in apps/web first.");
  process.exit(1);
}

const { Bun } = globalThis as unknown as { Bun: BunServe };
const server = Bun.serve({
  hostname: "localhost",
  port: PORT,
  fetch(request) {
    const path = normalize(decodeURIComponent(new URL(request.url).pathname));
    const file = join(ROOT, path);
    // A path that leaves the folder, or names no file, gets the page, as the app's own addresses do.
    const found =
      file.startsWith(ROOT.endsWith(sep) ? ROOT : ROOT + sep) &&
      existsSync(file) &&
      statSync(file).isFile();
    const target = found ? file : join(ROOT, "index.html");
    return new Response(readFileSync(target), {
      headers: { "content-type": TYPES[extname(target)] ?? "application/octet-stream" },
    });
  },
});
console.log(`The demo is at ${server.url.href}`);
