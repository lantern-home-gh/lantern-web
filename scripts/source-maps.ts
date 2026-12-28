// source-maps.ts: the release workflow's source map steps (.gitea/workflows/release.yml): the release name GlitchTip
// files them under, the names they're uploaded as, a check of the build's maps, and whether GlitchTip answers.

// Runs on the runner with Node alone. TEL-4 (#1875, SPEC Section 6.21; docs/decisions/1875-source-maps.md): a release
// build's browser source maps go to GlitchTip and never into the image, so GlitchTip can show an error's frames in
// Lantern's own source while no browser can fetch them.

import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, posix, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Where the maps' chunks are served, as `sentry-cli`'s `--url-prefix` names them. `~` stands for any origin, since a
 * household's own address serves them, and the reports drop it from every frame (`stackFrames` in `@app/shared`).
 */
export const URL_PREFIX = "~/_next/static";

/** A release's version, as its tag names it and the release workflow checks it (OPS-8). */
const VERSION = /^[0-9]+\.[0-9]+\.[0-9]+(-beta\.[1-9][0-9]*)?$/;

/**
 * The release GlitchTip files a tag's maps under: the tag without its v, the same version the image bakes in as
 * `APP_VERSION`, which the worker puts on every error it sends as the event's `release`. GlitchTip resolves an error's
 * frames only from the files of the release the event names, so the two must be equal.
 *
 * @param tag - The tag, such as `v1.0.0-beta.7`.
 * @returns The release, such as `1.0.0-beta.7`.
 * @throws Error for a tag that isn't vX.Y.Z or vX.Y.Z-beta.N.
 */
export function releaseName(tag: string): string {
  const version = tag.replace(/^v/u, "");
  if (!tag.startsWith("v") || !VERSION.test(version)) {
    throw new Error(`${tag} isn't vX.Y.Z or vX.Y.Z-beta.N`);
  }
  return version;
}

/**
 * The name a chunk is uploaded as, by its path under `.next/static`.
 *
 * @param path - The chunk's path under `.next/static`, such as `chunks/0a1b.js`.
 * @returns Its name, such as `~/_next/static/chunks/0a1b.js`.
 */
export function artifactName(path: string): string {
  return `${URL_PREFIX}/${path.split("\\").join("/").replace(/^\/+/u, "")}`;
}

/**
 * Whether an uploaded chunk is the file a report's frame names. A frame carries the chunk's path with its origin and
 * query string dropped (`/_next/static/chunks/0a1b.js`); GlitchTip pairs a frame with a file by the last part of the
 * path, and Sentry's own matching by the path after the `~`, so both must agree.
 *
 * @param name - The uploaded name, from {@link artifactName}.
 * @param frameFile - The frame's file, as the report carries it.
 * @returns True when they're the same file.
 */
export function namesFrame(name: string, frameFile: string): boolean {
  return (
    name.replace(/^~/u, "") === frameFile && name.split("/").at(-1) === frameFile.split("/").at(-1)
  );
}

/** A chunk's own reference to its map, the last line of a script or a style sheet. */
const MAP_REFERENCE = /(?:\/\/|\/\*)# sourceMappingURL=([^\s*]+)\s*(?:\*\/)?\s*$/u;

/**
 * The map a chunk names, resolved beside it. Turbopack names a map by its own hash rather than after its chunk
 * (`0a1b.js` names `37mz.js.map`), so the chunk's comment, which `sentry-cli` reads too, is what pairs them.
 *
 * @param path - The chunk's path under the folder.
 * @param text - The chunk's text.
 * @returns The map's path under the folder, or null for a chunk that names none or names a data: URL.
 */
export function mapOf(path: string, text: string): string | null {
  const reference = MAP_REFERENCE.exec(text)?.[1];
  if (reference === undefined || reference.startsWith("data:")) return null;
  return posix.normalize(posix.join(posix.dirname(path.split("\\").join("/")), reference));
}

/** What a build's maps hold. */
export interface MapCheck {
  /** How many maps a chunk names. */
  readonly maps: number;
  /** Maps a chunk names that aren't there, so its frames could never be resolved. */
  readonly missing: readonly string[];
}

/**
 * Checks the maps a build left: every map a chunk names must be there.
 *
 * @param chunks - Each script's and style sheet's path, with the map it names (from {@link mapOf}).
 * @param files - Every file's path under the folder.
 * @returns How many maps chunks name, and the ones missing.
 */
export function checkMaps(
  chunks: readonly { readonly path: string; readonly map: string | null }[],
  files: readonly string[],
): MapCheck {
  const present = new Set(files);
  const named = chunks.flatMap((chunk) => (chunk.map === null ? [] : [chunk.map]));
  return { maps: named.length, missing: named.filter((map) => !present.has(map)) };
}

/**
 * Whether GlitchTip answers at its address, so an unreachable server fails the step plainly.
 *
 * @param address - `GLITCHTIP_URL`, with or without its trailing slash.
 * @param fetcher - The fetch to use; tests pass a fake.
 * @returns True when its health check answers 2xx within 20 seconds.
 * Network calls: `GET <address>/_health/`.
 */
export async function answers(address: string, fetcher: typeof fetch = fetch): Promise<boolean> {
  try {
    const response = await fetcher(`${address.replace(/\/+$/u, "")}/_health/`, {
      signal: AbortSignal.timeout(20_000),
    });
    return response.ok;
  } catch {
    return false;
  }
}

/**
 * Every file under a folder, as paths relative to it.
 *
 * @param root - The folder.
 * @returns The paths.
 */
function filesUnder(root: string): string[] {
  const found: string[] = [];
  const walk = (folder: string) => {
    for (const entry of readdirSync(folder)) {
      const path = join(folder, entry);
      if (statSync(path).isDirectory()) walk(path);
      else found.push(relative(root, path));
    }
  };
  walk(root);
  return found;
}

// The workflow's commands:
//   node scripts/source-maps.ts release-name <tag>   prints the release the tag's maps are filed under
//   node scripts/source-maps.ts url-prefix           prints the names' prefix, for sentry-cli's --url-prefix
//   node scripts/source-maps.ts check <folder>       fails unless the folder's chunks name maps, all of them there
//   node scripts/source-maps.ts answers <address>    fails unless GlitchTip answers there
// NOTE: compares paths rather than using import.meta.main, as scripts/release.ts does, for an older Node on the runner.
if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [command, ...args] = process.argv.slice(2);
  try {
    if (command === "release-name" && args.length === 1) {
      console.log(releaseName(args[0] ?? ""));
    } else if (command === "url-prefix" && args.length === 0) {
      console.log(URL_PREFIX);
    } else if (command === "check" && args.length === 1) {
      const root = args[0] ?? "";
      const files = filesUnder(root);
      const chunks = files
        .filter((file) => file.endsWith(".js") || file.endsWith(".css"))
        .map((file) => ({ path: file, map: mapOf(file, readFileSync(join(root, file), "utf8")) }));
      const { maps, missing } = checkMaps(chunks, files);
      if (maps === 0) {
        throw new Error("The build left no source maps: was LANTERN_SOURCE_MAPS=1 passed?");
      }
      if (missing.length > 0) {
        throw new Error(`Chunks name maps that aren't there: ${missing.join(", ")}`);
      }
      console.log(`${String(maps)} source maps, each named by its chunk`);
    } else if (command === "answers" && args.length === 1) {
      if (!(await answers(args[0] ?? ""))) {
        throw new Error(`GlitchTip at ${args[0] ?? ""} doesn't answer from here`);
      }
      console.log("GlitchTip answers");
    } else {
      console.error(
        "Usage: node scripts/source-maps.ts release-name <tag> | url-prefix | check <folder> | answers <address>",
      );
      process.exitCode = 2;
    }
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}
