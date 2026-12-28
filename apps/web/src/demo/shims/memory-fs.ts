// memory-fs.ts: the demo's file system, in memory: what the server writes under APP_DATA_DIR (the placeholder photos,
// pictures), read back by the media route. It goes with the tab, as the database does.

import { Buffer } from "buffer";
import { nowInstant } from "@app/shared";

/** A file's bytes and when it last changed. */
interface File {
  data: Uint8Array;
  mtimeMs: number;
}

const files = new Map<string, File>();
const dirs = new Set<string>(["/"]);

/**
 * A path made absolute and plain: `.` and `..` resolved, no trailing slash.
 *
 * @param path - A path or a `file:` URL.
 * @returns The path.
 */
export function normal(path: string | URL): string {
  const text = path instanceof URL ? decodeURIComponent(path.pathname) : path;
  const parts: string[] = [];
  for (const part of text.split("/")) {
    if (part === "" || part === ".") continue;
    if (part === "..") parts.pop();
    else parts.push(part);
  }
  return `/${parts.join("/")}`;
}

/**
 * The folder a path is in.
 *
 * @param path - A plain path.
 * @returns Its folder.
 */
function parent(path: string): string {
  const index = path.lastIndexOf("/");
  return index <= 0 ? "/" : path.slice(0, index);
}

/**
 * An error as Node's file system throws them, with its code.
 *
 * @param code - `ENOENT`, `EEXIST`, and so on.
 * @param path - The path it's about.
 * @returns The error.
 */
function fsError(code: string, path: string): Error {
  return Object.assign(new Error(`${code}: ${path}`), { code, path });
}

/**
 * Makes a folder, and its parents when asked.
 *
 * @param path - The folder.
 * @param recursive - Whether to make missing parents, and accept one that exists.
 * @throws An `ENOENT` error for a missing parent, or `EEXIST` for an existing folder, without `recursive`.
 */
export function makeDir(path: string, recursive: boolean): void {
  const target = normal(path);
  if (dirs.has(target)) {
    if (recursive) return;
    throw fsError("EEXIST", target);
  }
  if (!dirs.has(parent(target))) {
    if (!recursive) throw fsError("ENOENT", target);
    makeDir(parent(target), true);
  }
  dirs.add(target);
}

/**
 * Writes a file, replacing one that's there.
 *
 * @param path - The file.
 * @param data - Its bytes or text.
 * @throws An `ENOENT` error when its folder doesn't exist.
 */
export function writeBytes(path: string, data: Uint8Array | string): void {
  const target = normal(path);
  if (!dirs.has(parent(target))) throw fsError("ENOENT", target);
  const bytes = typeof data === "string" ? new TextEncoder().encode(data) : new Uint8Array(data);
  files.set(target, { data: bytes, mtimeMs: nowInstant().epochMilliseconds });
}

/**
 * Reads a file.
 *
 * @param path - The file.
 * @returns Its bytes, as a Buffer.
 * @throws An `ENOENT` error when it doesn't exist.
 */
export function readBytes(path: string): Buffer {
  const file = files.get(normal(path));
  if (file === undefined) throw fsError("ENOENT", normal(path));
  return Buffer.from(file.data);
}

/**
 * Whether a file or folder exists.
 *
 * @param path - The path.
 * @returns True when it does.
 */
export function exists(path: string): boolean {
  const target = normal(path);
  return files.has(target) || dirs.has(target);
}

/** What `stat` answers, as much of Node's `Stats` as the server reads. */
export interface Stats {
  readonly size: number;
  readonly mtimeMs: number;
  isFile(): boolean;
  isDirectory(): boolean;
}

/**
 * A file's or folder's size and kind.
 *
 * @param path - The path.
 * @returns Its stats.
 * @throws An `ENOENT` error when it doesn't exist.
 */
export function statPath(path: string): Stats {
  const target = normal(path);
  const file = files.get(target);
  if (file === undefined && !dirs.has(target)) throw fsError("ENOENT", target);
  const mtimeMs = file?.mtimeMs ?? 0;
  return {
    size: file?.data.length ?? 0,
    mtimeMs,
    isFile: () => file !== undefined,
    isDirectory: () => file === undefined,
  };
}

/**
 * The names in a folder.
 *
 * @param path - The folder.
 * @returns Its files' and folders' names, sorted.
 * @throws An `ENOENT` error when it doesn't exist.
 */
export function list(path: string): { name: string; directory: boolean }[] {
  const target = normal(path);
  if (!dirs.has(target)) throw fsError("ENOENT", target);
  const prefix = target === "/" ? "/" : `${target}/`;
  const names = new Map<string, boolean>();
  for (const [entries, directory] of [
    [files.keys(), false],
    [dirs.values(), true],
  ] as const) {
    for (const entry of entries) {
      if (entry === target || !entry.startsWith(prefix)) continue;
      const rest = entry.slice(prefix.length);
      if (!rest.includes("/")) names.set(rest, directory);
    }
  }
  return [...names]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([name, directory]) => ({ name, directory }));
}

/**
 * Moves a file or folder.
 *
 * @param from - Where it is.
 * @param to - Where it goes, replacing a file there.
 * @throws An `ENOENT` error when `from` doesn't exist.
 */
export function move(from: string, to: string): void {
  const source = normal(from);
  const target = normal(to);
  const file = files.get(source);
  if (file !== undefined) {
    files.delete(source);
    files.set(target, file);
    return;
  }
  if (!dirs.has(source)) throw fsError("ENOENT", source);
  for (const path of [...files.keys(), ...dirs]) {
    if (path !== source && !path.startsWith(`${source}/`)) continue;
    const moved = target + path.slice(source.length);
    const entry = files.get(path);
    if (entry === undefined) {
      dirs.delete(path);
      dirs.add(moved);
    } else {
      files.delete(path);
      files.set(moved, entry);
    }
  }
}

/**
 * Removes a file, or a folder with what's in it.
 *
 * @param path - The path.
 * @param force - Whether a missing path is fine.
 * @throws An `ENOENT` error for a missing path without `force`.
 */
export function remove(path: string, force: boolean): void {
  const target = normal(path);
  if (!exists(target)) {
    if (force) return;
    throw fsError("ENOENT", target);
  }
  files.delete(target);
  for (const entry of [...files.keys()]) if (entry.startsWith(`${target}/`)) files.delete(entry);
  for (const entry of [...dirs]) {
    if (entry === target || entry.startsWith(`${target}/`)) dirs.delete(entry);
  }
}
