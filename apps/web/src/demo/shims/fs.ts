// fs.ts: the demo's node:fs, on the in-memory file system (memory-fs.ts): what the media route and the seed call.

import type { Buffer } from "buffer";
import { exists, list, makeDir, readBytes, remove, statPath, type Stats } from "./memory-fs";

/**
 * Whether a file or folder exists.
 *
 * @param path - The path.
 * @returns True when it does.
 */
export function existsSync(path: string): boolean {
  return exists(path);
}

/**
 * Reads a file.
 *
 * @param path - The file.
 * @param encoding - `utf8` for text; none for a Buffer.
 * @returns Its bytes or text.
 */
export function readFileSync(path: string, encoding?: BufferEncoding): Buffer | string {
  const bytes = readBytes(path);
  return encoding === undefined ? bytes : bytes.toString(encoding);
}

/**
 * The names in a folder.
 *
 * @param path - The folder.
 * @returns Its names.
 */
export function readdirSync(path: string): string[] {
  return list(path).map((entry) => entry.name);
}

/**
 * Makes a folder.
 *
 * @param path - The folder.
 * @param options - How to make it.
 * @param options.recursive - Whether to make its parents too, and accept one that exists.
 */
export function mkdirSync(path: string, options?: { recursive?: boolean }): void {
  makeDir(path, options?.recursive === true);
}

/**
 * Removes a file or folder.
 *
 * @param path - The path.
 * @param options - How to remove it.
 * @param options.force - Whether a missing path is fine.
 */
export function rmSync(path: string, options?: { force?: boolean }): void {
  remove(path, options?.force === true);
}

/**
 * A file's or folder's size and kind.
 *
 * @param path - The path.
 * @returns Its stats.
 */
export function statSync(path: string): Stats {
  return statPath(path);
}

/**
 * A file's bytes in one range, as a stream. The media route hands it to `Readable.toWeb`, which the demo's stream
 * passes through (stream.ts), so it's a web stream already.
 *
 * @param path - The file.
 * @param range - Which bytes, as Node's options name them.
 * @param range.start - The first byte.
 * @param range.end - The last byte, inclusive.
 * @returns The bytes, as one chunk.
 */
export function createReadStream(
  path: string,
  range?: { start?: number; end?: number },
): ReadableStream<Uint8Array> {
  const bytes = readBytes(path);
  const chunk = bytes.subarray(
    range?.start ?? 0,
    range?.end === undefined ? undefined : range.end + 1,
  );
  return new ReadableStream({
    start(controller) {
      controller.enqueue(new Uint8Array(chunk));
      controller.close();
    },
  });
}
