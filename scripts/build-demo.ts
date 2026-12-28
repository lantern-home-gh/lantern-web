// build-demo.ts: builds the browser demo as static files in apps/web/dist/demo/: the app's bundle with the demo's
// page, and the demo's server as one module worker script with its WebAssembly. `bun run build:demo` in apps/web.

// The server code was written for Node (docs/decisions/1292-browser-demo.md). The build fills what a browser lacks:
// - Prisma's client for edge runtimes, generated from a copy of the schema, stands in for the Node one, and its query
//   compiler loads from a file instead of being embedded;
// - every Node built-in becomes a module whose exports throw "isn't in the demo", except the few src/demo/shims/
//   implements, and the server-only packages the demo never calls become the same;
// - the route table and the migrations become modules of their own.
// The page is the phone app's static bundle (next.config.ts's bundleConfig) with LANTERN_DEMO set, which renders the
// demo's page instead (docs/decisions/1296-demo-page.md); the worker goes beside it, in demo-server/.

import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { builtinModules } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";

/** A module a plugin resolves or loads, as Bun's plugin API passes it. */
interface PluginArgs {
  readonly path: string;
  readonly importer: string;
  readonly namespace: string;
}

/** What a plugin's resolver answers: a path, in a namespace of its own or Bun's. */
type Resolved = { path: string; namespace?: string } | undefined;

/** What a plugin's loader answers: the module's source. */
interface Loaded {
  contents: string;
  loader: "js" | "ts";
  resolveDir?: string;
}

/** A Bun build plugin, as much of its API as this script uses. */
interface BunPlugin {
  name: string;
  setup(build: {
    onResolve(options: { filter: RegExp }, resolve: (args: PluginArgs) => Resolved): void;
    onLoad(
      options: { filter: RegExp; namespace: string },
      load: (args: PluginArgs) => Loaded | Promise<Loaded>,
    ): void;
  }): void;
}

/**
 * The Bun APIs this script calls. The repository carries no Bun types, which would change the browser globals the E2E
 * tests are checked against, so they're declared here.
 */
interface BunApi {
  build(
    options: Record<string, unknown> & { plugins: BunPlugin[] },
  ): Promise<{ success: boolean; logs: unknown[] }>;
  resolveSync(specifier: string, from: string): string;
  spawnSync(
    command: string[],
    options: {
      cwd: string;
      env: Record<string, string | undefined>;
      stdout: "inherit";
      stderr: "inherit";
    },
  ): { exitCode: number | null };
}

const bun = (globalThis as unknown as { Bun: BunApi }).Bun;

const WEB = resolve(import.meta.dirname, "../apps/web");
const CORE = resolve(import.meta.dirname, "../packages/core");
const SITE = join(WEB, "dist/demo");
const OUT = join(SITE, "demo-server");
const API = join(WEB, "src/app/api/v1");
const SHIMS = join(WEB, "src/demo/shims");
const NODE_PRISMA = join(CORE, "src/generated/prisma");
const EDGE_PRISMA = join(CORE, "src/generated/prisma-edge");
const PGLITE = dirname(bun.resolveSync("@electric-sql/pglite", CORE));

/** Node built-ins whose exports the demo implements, by module name. */
const SHIMMED: Readonly<Record<string, string>> = {
  crypto: "crypto.ts",
  fs: "fs.ts",
  "fs/promises": "fs-promises.ts",
  os: "os.ts",
  process: "process.ts",
  stream: "stream.ts",
  url: "url.ts",
  zlib: "zlib.ts",
};

/** Node built-ins left to Bun's own browser polyfills, which cover what the server code uses of them. */
const POLYFILLED = new Set([
  "buffer",
  "events",
  "path",
  "string_decoder",
  "util",
  "assert",
  "querystring",
]);

/** Packages the server imports for what the demo leaves out: AI, the job queue, the inbox, images, recipe pages. */
const STUBBED_PACKAGES = new Set([
  "@anthropic-ai/sdk",
  "@anthropic-ai/sdk/helpers/zod",
  "@prisma/adapter-pg",
  "imapflow",
  "libheif-js/wasm-bundle",
  "mailparser",
  "parse5",
  "pg",
  "pg-boss",
  "sharp",
]);

/**
 * Generates Prisma's client for edge runtimes, beside the Node one, from a copy of the schema whose generator says
 * `workerd`. The schema itself stays as it is, so the server's own generate is unchanged.
 */
function generateEdgeClient(): void {
  const schema = mkdtempSync(join(tmpdir(), "lantern-demo-schema-"));
  try {
    cpSync(join(CORE, "prisma/schema"), schema, { recursive: true });
    const main = join(schema, "schema.prisma");
    const generator = `generator client {\n  provider = "prisma-client"\n  output   = ${JSON.stringify(EDGE_PRISMA)}\n  runtime  = "workerd"\n}`;
    writeFileSync(
      main,
      readFileSync(main, "utf8").replace(/generator client \{[^}]*\}/s, generator),
    );
    const result = bun.spawnSync(
      ["bun", "x", "prisma", "generate", "--no-hints", "--schema", schema],
      {
        cwd: CORE,
        env: { ...process.env, CHECKPOINT_DISABLE: "1" },
        stdout: "inherit",
        stderr: "inherit",
      },
    );
    if (result.exitCode !== 0) throw new Error("prisma generate failed for the demo's edge client");
  } finally {
    rmSync(schema, { recursive: true, force: true });
  }
}

/**
 * A module whose every export throws when used, for a Node built-in or a package the demo never calls. The names
 * come from the real module, loaded here in Bun, so every import of it resolves.
 *
 * @param specifier - What the server code imports.
 * @param skip - Names a shim implements, left out of the stubs.
 * @returns The module's source.
 */
async function stubSource(
  specifier: string,
  skip: ReadonlySet<string> = new Set(),
): Promise<string> {
  // Packages resolve from @app/core, whose dependencies they are; built-ins from anywhere.
  const target = specifier.startsWith("node:") ? specifier : bun.resolveSync(specifier, CORE);
  const real = (await import(target)) as Record<string, unknown>;
  const names = Object.keys(real).filter(
    (name) => name !== "default" && !skip.has(name) && /^[A-Za-z_$][\w$]*$/.test(name),
  );
  return [
    // A function that throws when called, whose properties are itself. Constructing one gives an object whose
    // methods answer more of the same without throwing, since modules build such objects as they load (the guarded
    // fetch's BlockList); only calling the module's own functions fails, in what the demo leaves out.
    `const quiet = new Proxy(function () {}, { get: (target, key) => (key === "prototype" ? {} : key === Symbol.toPrimitive ? () => "" : quiet), apply: () => quiet, construct: () => quiet });`,
    `const unavailable = (name) => new Proxy(function () {}, { get: (target, key) => (key === "prototype" ? {} : unavailable(name + "." + String(key))), apply: () => { throw new Error(${JSON.stringify(specifier)} + " " + name + " isn't in the demo"); }, construct: () => quiet });`,
    ...names.map((name) => `export const ${name} = unavailable(${JSON.stringify(name)});`),
    `export default { ${names.join(", ")} };`,
  ].join("\n");
}

/**
 * The names a shim file exports, read from its source.
 *
 * @param file - The shim's file.
 * @returns Its exported names.
 */
function shimExports(file: string): Set<string> {
  const source = readFileSync(file, "utf8");
  return new Set(
    [...source.matchAll(/^export (?:async )?(?:const|function|class) (\w+)/gm)].map(
      (match) => match[1] ?? "",
    ),
  );
}

/** Node built-ins and server-only packages, as shims, stubs, or Bun's polyfills. */
const nodePlugin: BunPlugin = {
  name: "demo-node",
  setup(build) {
    const builtins = new Set(builtinModules);
    build.onResolve({ filter: /.*/ }, (args) => {
      if (STUBBED_PACKAGES.has(args.path)) return { path: args.path, namespace: "demo-stub" };
      const name = args.path.replace(/^node:/, "");
      if (!builtins.has(name) || POLYFILLED.has(name)) return undefined;
      return { path: name, namespace: "demo-node" };
    });
    build.onLoad({ filter: /.*/, namespace: "demo-stub" }, async (args) => ({
      contents: await stubSource(args.path),
      loader: "js",
    }));
    build.onLoad({ filter: /.*/, namespace: "demo-node" }, async (args) => {
      const shim = SHIMMED[args.path];
      if (shim === undefined) {
        return { contents: await stubSource(`node:${args.path}`), loader: "js" };
      }
      // The shim's own exports, then stubs for the rest of the module's.
      const file = join(SHIMS, shim);
      const own = shimExports(file);
      const stubs = await stubSource(`node:${args.path}`, own);
      const named = [...own].join(", ");
      const contents = [
        `export * from ${JSON.stringify(file)};`,
        `import * as own from ${JSON.stringify(file)};`,
        stubs.replace(/^export default \{ (.*) \};$/m, `export default { ...own, $1 };`),
        named === "" ? "" : `// Implemented by ${shim}: ${named}.`,
      ].join("\n");
      return { contents, loader: "js", resolveDir: SHIMS };
    });
  },
};

/** Prisma's edge client in place of the Node one, and its query compiler handed over at boot (bundle.ts). */
const prismaPlugin: BunPlugin = {
  name: "demo-prisma",
  setup(build) {
    build.onResolve({ filter: /generated\/prisma(\/|$)/ }, (args) => {
      if (!args.path.startsWith(".")) return undefined;
      const absolute = resolve(dirname(args.importer), args.path);
      if (!absolute.startsWith(NODE_PRISMA)) return undefined;
      const edge = join(EDGE_PRISMA, relative(NODE_PRISMA, absolute));
      return { path: edge.endsWith(".ts") ? edge : `${edge}.ts` };
    });
    // The edge client imports its compiler as a WebAssembly module (Cloudflare's convention). A live binding, set by
    // provideQueryCompiler before the first query, stands in for it.
    build.onResolve({ filter: /\.wasm\?module$|^virtual:prisma-query-compiler$/ }, () => ({
      path: "query-compiler",
      namespace: "demo-virtual",
    }));
  },
};

/** The route table and the migrations, as modules. */
const tablesPlugin: BunPlugin = {
  name: "demo-tables",
  setup(build) {
    build.onResolve({ filter: /^virtual:demo-(routes|migrations)$/ }, (args) => ({
      path: args.path.replace("virtual:demo-", ""),
      namespace: "demo-virtual",
    }));
    build.onResolve({ filter: /^server-only$/ }, () => ({
      path: "server-only",
      namespace: "demo-virtual",
    }));
    build.onLoad({ filter: /.*/, namespace: "demo-virtual" }, (args) => {
      switch (args.path) {
        case "routes":
          return { contents: routesSource(), loader: "ts", resolveDir: WEB };
        case "migrations":
          return { contents: migrationsSource(), loader: "js" };
        case "query-compiler":
          return {
            contents:
              "let compiled;\nexport { compiled as default };\nexport function provideQueryCompiler(module) { compiled = module; }",
            loader: "js",
          };
        default:
          // server-only throws outside React Server Components; the demo's server is server code in a worker.
          return { contents: "export {};", loader: "js" };
      }
    });
  },
};

/**
 * The route table's module: every route file under `app/api/v1/`, imported.
 *
 * @returns Its source.
 */
function routesSource(): string {
  const files = readdirSync(API, { recursive: true, encoding: "utf8" })
    .filter((file) => file.endsWith("route.ts"))
    .map((file) => file.replaceAll("\\", "/"))
    .sort();
  const imports = files.map(
    (file, index) => `import * as route${String(index)} from ${JSON.stringify(join(API, file))};`,
  );
  const entries = files.map(
    (file, index) =>
      `{ dir: ${JSON.stringify(file.replace(/\/route\.ts$/, ""))}, module: route${String(index)} }`,
  );
  return `${imports.join("\n")}\nexport const ROUTES = [\n${entries.join(",\n")}\n];`;
}

/**
 * The migrations' module: every migration's SQL, in name order.
 *
 * @returns Its source.
 */
function migrationsSource(): string {
  const dir = join(CORE, "prisma/migrations");
  const migrations = readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort()
    .map((name) => ({ name, sql: readFileSync(join(dir, name, "migration.sql"), "utf8") }));
  return `export const MIGRATIONS = ${JSON.stringify(migrations)};`;
}

/**
 * Builds the demo's page: the app's static bundle, with LANTERN_DEMO, into dist/demo/.
 *
 * @throws Error when Next.js's build fails.
 */
function buildPage(): void {
  rmSync(SITE, { recursive: true, force: true });
  const result = bun.spawnSync(["bun", "x", "next", "build"], {
    cwd: WEB,
    env: { ...process.env, LANTERN_BUNDLE: "1", LANTERN_DEMO: "1", NEXT_TELEMETRY_DISABLED: "1" },
    stdout: "inherit",
    stderr: "inherit",
  });
  if (result.exitCode !== 0) throw new Error("next build failed for the demo's page");
}

generateEdgeClient();
buildPage();
mkdirSync(OUT, { recursive: true });
const result = await bun.build({
  entrypoints: [join(WEB, "src/demo/worker.ts")],
  outdir: OUT,
  naming: "server.js",
  target: "browser",
  format: "esm",
  minify: true,
  sourcemap: "linked",
  tsconfig: join(WEB, "tsconfig.json"),
  define: { "process.env.NODE_ENV": JSON.stringify("production") },
  plugins: [tablesPlugin, prismaPlugin, nodePlugin],
  throw: false,
});
if (!result.success) {
  for (const log of result.logs) console.error(log);
  process.exit(1);
}
// The service worker that forwards photos (media-worker.ts): a classic script at the origin's root, the scope it
// needs, with nothing to import.
const media = await bun.build({
  entrypoints: [join(WEB, "src/demo/media-worker.ts")],
  outdir: SITE,
  naming: "demo-sw.js",
  target: "browser",
  format: "iife",
  minify: true,
  plugins: [],
  throw: false,
});
if (!media.success) {
  for (const log of media.logs) console.error(log);
  process.exit(1);
}
cpSync(join(EDGE_PRISMA, "internal/query_compiler_fast_bg.wasm"), join(OUT, "query-compiler.wasm"));
for (const file of ["pglite.wasm", "pglite.data", "initdb.wasm"]) {
  cpSync(join(PGLITE, file), join(OUT, file));
}
for (const file of readdirSync(OUT).sort()) {
  console.log(`demo-server/${file}\t${(statSync(join(OUT, file)).size / 1_048_576).toFixed(1)} MB`);
}
