// build.ts: bundles the worker, lantern-admin, and the HEIC decoding thread into one JavaScript file each with
// esbuild, so the image runs them with plain Bun and no TypeScript tooling (docs/decisions/6-worker.md).

// `bun run build` runs it.

import { build } from "esbuild";

/**
 * Bundles src/main.ts and everything it imports, workspace and npm packages alike, into one ES module.
 *
 * Side effects: writes the bundle and its source map (`<outfile>.map`).
 *
 * @param outfile - Where to write the bundle.
 * @throws Error if esbuild reports an error, such as an import it can't resolve.
 */
export async function buildWorker(outfile: string): Promise<void> {
  await bundle(new URL("src/main.ts", import.meta.url).pathname, outfile);
}

/**
 * Bundles lantern-admin, the operator's CLI (src/admin/main.ts), the same way.
 *
 * @param outfile - Where the bundle goes.
 * @returns Resolves once it is written.
 */
export async function buildAdmin(outfile: string): Promise<void> {
  await bundle(new URL("src/admin/main.ts", import.meta.url).pathname, outfile);
}

/**
 * Bundles the thread that decodes a HEIC (`heic-thread.ts` in @app/core) with libheif-js inside it, about 2 MB of
 * WebAssembly carried as text. It is a file of its own because a worker thread runs a script by its path, and it
 * keeps libheif-js out of the worker's own bundle, so the WebAssembly loads only when a HEIC arrives
 * (docs/decisions/587-worker-image.md).
 *
 * @param outfile - Where the bundle goes.
 * @returns Resolves once it is written.
 */
export async function buildHeicThread(outfile: string): Promise<void> {
  await bundle(
    new URL("../../packages/core/src/images/heic-thread.ts", import.meta.url).pathname,
    outfile,
  );
}

/**
 * Bundles one entry point with everything it imports.
 *
 * @param entry - The entry file.
 * @param outfile - Where the bundle goes.
 * @returns Resolves once it is written.
 */
async function bundle(entry: string, outfile: string): Promise<void> {
  await build({
    entryPoints: [entry],
    outfile,
    bundle: true,
    platform: "node",
    format: "esm",
    target: "node24",
    // NOTE: Bun doesn't apply source maps to the JavaScript it runs, linked or inline, so the worker's stack traces name
    // the bundle's lines (unminified, with function names). The map beside it is for reading a trace against the
    // source by hand (docs/decisions/322-bun.md).
    sourcemap: "linked",
    // The mappings only, not every source file's text: the embedded sources (1,034 files) made the map, and under Node
    // the worker's idle memory, about 49 MiB bigger (#153).
    sourcesContent: false,
    // @app/core imports `server-only`, which throws unless it resolves under the react-server condition, the marker for
    // code that must stay on the server. The worker is server code.
    conditions: ["react-server"],
    // Bundled CommonJS packages (pg, pino) call require(), which ES modules don't have.
    banner: {
      js: 'import { createRequire } from "node:module"; const require = createRequire(import.meta.url);',
    },
    // pg's optional native bindings, loaded only on request; the worker never asks. sharp is a native module that
    // can't be bundled: core loads it on first use, the image copies it beside the bundles (docker/Dockerfile), and
    // from dist/, where the local stack runs the worker, it resolves through @app/worker's own dependency on it.
    external: ["pg-native", "sharp"],
    // The release the image is built as, which usage and error reports name (TEL-3): the image's build stage has it as
    // an argument, and the runtime's environment doesn't, so it's baked in as the web build bakes it.
    define: { "process.env.APP_VERSION": JSON.stringify(process.env.APP_VERSION ?? "dev") },
    logLevel: "warning",
  });
}

if (import.meta.main) {
  await buildWorker(new URL("dist/worker.mjs", import.meta.url).pathname);
  await buildAdmin(new URL("dist/admin.mjs", import.meta.url).pathname);
  await buildHeicThread(new URL("dist/heic-thread.mjs", import.meta.url).pathname);
}
