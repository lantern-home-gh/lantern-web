// bundle.ts: the demo's server as one script for the browser: the route table, the migrations, and PGlite and
// Prisma's WebAssembly loaded from the files beside it. `bun run build:demo` builds it (scripts/build-demo.ts).

import "./globals";
import { PGlite } from "@electric-sql/pglite";
// These three exist only in the build, which writes them (scripts/build-demo.ts); demo-modules.d.ts types them.

import { MIGRATIONS } from "virtual:demo-migrations";

import { ROUTES } from "virtual:demo-routes";

import { provideQueryCompiler } from "virtual:prisma-query-compiler";
import { startDemoServer, type DemoServer } from "./server";

/** The files the build copies beside the script. */
const FILES = {
  queryCompiler: "query-compiler.wasm",
  pglite: "pglite.wasm",
  initdb: "initdb.wasm",
  data: "pglite.data",
} as const;

/**
 * Boots the demo's server from the script's own folder: fetches and compiles the WebAssembly, starts PGlite, and
 * migrates and seeds it.
 *
 * @param origin - The page's origin, as the app's address.
 * @param timeZone - The visitor's time zone, which the demo household is seeded in.
 * @returns The server.
 * @throws Whatever fetching a file, compiling it, or booting throws.
 * Side effects: fetches the files beside the script; see `startDemoServer` for the rest.
 */
export async function bootDemoServer(origin: string, timeZone?: string): Promise<DemoServer> {
  const [queryCompiler, pgliteWasmModule, initdbWasmModule, fsBundle] = await Promise.all([
    compile(FILES.queryCompiler),
    compile(FILES.pglite),
    compile(FILES.initdb),
    fetchFile(FILES.data).then((response) => response.blob()),
  ]);
  provideQueryCompiler(queryCompiler);
  const pglite = await PGlite.create({ pgliteWasmModule, initdbWasmModule, fsBundle });
  return startDemoServer({ pglite, migrations: MIGRATIONS, routes: ROUTES, origin, timeZone });
}

/**
 * Fetches a file beside the script.
 *
 * @param name - Its name.
 * @returns The response.
 * @throws Error when it doesn't answer 200.
 */
async function fetchFile(name: string): Promise<Response> {
  const response = await fetch(new URL(name, import.meta.url));
  if (!response.ok) throw new Error(`The demo couldn't load ${name}: ${String(response.status)}.`);
  return response;
}

/**
 * Fetches and compiles a WebAssembly file beside the script. It reads the bytes rather than streaming them, so a
 * server that doesn't send `application/wasm` still works.
 *
 * @param name - Its name.
 * @returns The compiled module.
 */
async function compile(name: string): Promise<WebAssembly.Module> {
  const response = await fetchFile(name);
  return WebAssembly.compile(await response.arrayBuffer());
}
