// store.ts: what a place that keeps photo files can do: write, read, and remove them by name. There are two, the
// disk (disk-store.ts) and a bucket (bucket-store.ts). Callers go through this, so none of them knows where a file is.

// Every store must tell a file that isn't there from one it can't get at. Callers act on "not there": they answer 404,
// leave a file out of an export, or refuse a picture. So that is null, only ever on the store's definite word, and
// anything else is thrown (docs/decisions/2170-one-store-for-photo-files.md).

import { parseMediaKey } from "@app/shared";
import type { AskedRange, Part } from "./range";

declare const checked: unique symbol;

/** A file's name, the same in every store: `photos/<photo's id>/<media key>` or `uploads/<upload's file>`. */
export type StoredName = string & { readonly [checked]: "file" };

/** Everything of one photo: `photos/<photo's id>/`. */
export type StoredFolder = string & { readonly [checked]: "folder" };

/** A relative's upload, as it's stored: its id, and the extension its bytes say. */
const UPLOAD_NAME = /^[0-9a-f-]{36}\.(?:jpg|png|gif|webp|avif|heic)$/;

/**
 * The stored name of a photo's file.
 *
 * SECURITY: the key must parse as `<UUIDv7>.<rendition>.<format>`. Names are made only here and below, and a store takes
 * nothing else, so no key, however it was made, reaches another file.
 *
 * @param key - The media key.
 * @returns The name.
 * @throws Error for a key that doesn't parse.
 */
export function photoName(key: string): StoredName {
  const parsed = parseMediaKey(key);
  if (parsed === null) throw new Error("Not a media key.");
  return `photos/${parsed.id}/${key}` as StoredName;
}

/**
 * The folder of a photo's files.
 *
 * @param id - The photo's id.
 * @returns The folder.
 * @throws Error for anything but a UUIDv7.
 */
export function photoFolder(id: string): StoredFolder {
  // Through a key, so the id is checked as every other name's is.
  if (parseMediaKey(`${id}.thumb.webp`)?.id !== id) throw new Error("Not a photo's id.");
  return `photos/${id}/` as StoredFolder;
}

/**
 * The stored name of a relative's upload.
 *
 * @param file - Its file, as `photo_upload` names it.
 * @returns The name.
 * @throws Error for a name that isn't one uploadFile (uploads/files.ts) makes.
 */
export function uploadName(file: string): StoredName {
  if (!UPLOAD_NAME.test(file)) throw new Error(`${file} isn't an upload's file.`);
  return `uploads/${file}` as StoredName;
}

/** What a store says about a file without reading it. */
export interface FileStat {
  readonly size: number;
  /** Changes when the file does, for an ETag. */
  readonly version: string;
}

/** A file's bytes: streamed, or whole where a store has them in memory anyway. */
export type FileBody = ReadableStream<Uint8Array> | Uint8Array<ArrayBuffer>;

/** A file as it was read, by HTTP's own numbers. */
export type FileRead =
  | { readonly status: 200; readonly size: number; readonly body: FileBody }
  /** The part asked for, and the whole file's size. */
  | (Part & { readonly status: 206; readonly size: number; readonly body: FileBody })
  /** The range lies past the file's end. The size is null where a store isn't told it. */
  | { readonly status: 416; readonly size: number | null };

/** What to read of a file, and for whom. */
export interface ReadOptions {
  /** The range; all of the file without one. */
  readonly range?: AskedRange | null;
  /** The browser's request. Once it aborts nothing more is fetched, and its own reason is thrown. */
  readonly signal?: AbortSignal;
}

/** A place that keeps photo files. Every call may be repeated. */
export interface FileStore {
  /**
   * Writes a file, replacing any. A reader never sees half of one.
   *
   * @param name - Its name, whose extension says its type.
   * @param bytes - All of it.
   */
  write(name: StoredName, bytes: Uint8Array): Promise<void>;
  /**
   * A file's size and version.
   *
   * @param name - Its name.
   * @returns Them, or null when it isn't there.
   */
  stat(name: StoredName): Promise<FileStat | null>;
  /**
   * Reads a file, or a range of it, to send on.
   *
   * @param name - Its name.
   * @param options - What of it.
   * @returns The file, or null when it isn't there. A body that fails partway gives its reader an error, never an early
   *   end, and one nobody reads holds nothing open.
   */
  read(name: StoredName, options?: ReadOptions): Promise<FileRead | null>;
  /**
   * Reads a file into memory.
   *
   * @param name - Its name.
   * @returns Its bytes, or null when it isn't there.
   */
  readWhole(name: StoredName): Promise<Uint8Array<ArrayBuffer> | null>;
  /**
   * Removes a file, or everything of a photo, that was someone's. A store that can keeps it aside for a while first, so a
   * mistake can be put right. What isn't there is no failure.
   *
   * @param target - The file or folder.
   */
  remove(target: StoredName | StoredFolder): Promise<void>;
  /**
   * Removes files at once and for good: ones written for a row that was then never saved, which nobody has seen.
   *
   * @param target - The file or folder.
   */
  discard(target: StoredName | StoredFolder): Promise<void>;
}
