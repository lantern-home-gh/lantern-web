// fs-promises.ts: the demo's node:fs/promises, on the in-memory file system (memory-fs.ts).

import type { Buffer } from "buffer";
import {
  exists,
  list,
  makeDir,
  move,
  normal,
  readBytes,
  remove,
  statPath,
  writeBytes,
  type Stats,
} from "./memory-fs";

/**
 * Makes a folder.
 *
 * @param path - The folder.
 * @param options - How to make it.
 * @param options.recursive - Whether to make its parents too, and accept one that exists.
 * @returns Once made.
 */
export async function mkdir(path: string, options?: { recursive?: boolean }): Promise<void> {
  makeDir(path, options?.recursive === true);
  return Promise.resolve();
}

/**
 * Makes a new folder whose name starts with a prefix.
 *
 * @param prefix - The prefix, such as `/tmp/lantern-`.
 * @returns The folder's path.
 */
export async function mkdtemp(prefix: string): Promise<string> {
  const path = `${prefix}${crypto.randomUUID().slice(0, 8)}`;
  makeDir(path, true);
  return Promise.resolve(path);
}

/**
 * Writes a file.
 *
 * @param path - The file.
 * @param data - Its bytes or text.
 * @returns Once written.
 */
export async function writeFile(path: string, data: Uint8Array | string): Promise<void> {
  writeBytes(path, data);
  return Promise.resolve();
}

/**
 * Reads a file.
 *
 * @param path - The file.
 * @param encoding - `utf8` for text; none for a Buffer.
 * @returns Its bytes or text.
 */
export async function readFile(
  path: string,
  encoding?: BufferEncoding | { encoding?: BufferEncoding },
): Promise<Buffer | string> {
  const bytes = readBytes(path);
  const name = typeof encoding === "object" ? encoding.encoding : encoding;
  return Promise.resolve(name === undefined ? bytes : bytes.toString(name));
}

/**
 * Moves a file or folder.
 *
 * @param from - Where it is.
 * @param to - Where it goes.
 * @returns Once moved.
 */
export async function rename(from: string, to: string): Promise<void> {
  move(from, to);
  return Promise.resolve();
}

/**
 * Removes a file or folder.
 *
 * @param path - The path.
 * @param options - How to remove it.
 * @param options.force - Whether a missing path is fine.
 * @param options.recursive - Accepted for Node's callers; a folder always goes with what's in it.
 * @returns Once removed.
 */
export async function rm(
  path: string,
  options?: { force?: boolean; recursive?: boolean },
): Promise<void> {
  remove(path, options?.force === true);
  return Promise.resolve();
}

/** A folder's entry, as `readdir` with `withFileTypes` answers. */
interface Dirent {
  readonly name: string;
  readonly parentPath: string;
  isFile(): boolean;
  isDirectory(): boolean;
}

/**
 * The names in a folder.
 *
 * @param path - The folder.
 * @param options - What to answer with.
 * @param options.withFileTypes - Whether to answer with entries instead of names.
 * @returns Its names or entries.
 */
export async function readdir(
  path: string,
  options?: { withFileTypes?: boolean },
): Promise<string[] | Dirent[]> {
  const entries = list(path);
  if (options?.withFileTypes !== true) return Promise.resolve(entries.map((entry) => entry.name));
  return Promise.resolve(
    entries.map((entry) => ({
      name: entry.name,
      parentPath: normal(path),
      isFile: () => !entry.directory,
      isDirectory: () => entry.directory,
    })),
  );
}

/**
 * A file's or folder's size and kind.
 *
 * @param path - The path.
 * @returns Its stats.
 */
export async function stat(path: string): Promise<Stats> {
  return Promise.resolve(statPath(path));
}

/**
 * Sets a file's times, which the in-memory file system doesn't keep apart from its last change.
 *
 * @param path - The file.
 * @returns Once checked that it exists.
 */
export async function utimes(path: string): Promise<void> {
  statPath(path);
  return Promise.resolve();
}

/**
 * Sets a file's mode, which the in-memory file system doesn't keep.
 *
 * @param path - The file.
 * @returns Once checked that it exists.
 */
export async function chmod(path: string): Promise<void> {
  if (!exists(path)) statPath(path);
  return Promise.resolve();
}
