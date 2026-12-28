// url.ts: the demo's node:url: file URLs as paths, and the URL classes the browser has.

export const { URL, URLSearchParams } = globalThis;

/**
 * A file URL as a path.
 *
 * @param url - A `file:` URL.
 * @returns Its path.
 */
export function fileURLToPath(url: string | URL): string {
  return decodeURIComponent(new URL(url).pathname);
}

/**
 * A path as a file URL.
 *
 * @param path - An absolute path.
 * @returns Its URL.
 */
export function pathToFileURL(path: string): URL {
  return new URL(`file://${encodeURI(path)}`);
}
