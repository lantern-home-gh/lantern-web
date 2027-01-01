// disk-store.ts: photo files on the server's own disk, under APP_DATA_DIR: `photos/` and `uploads/`, written whole and
// readable only by Lantern.

import { createReadStream } from "node:fs";
import { mkdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { rangeWithin, type Part } from "./range";
import type { FileStore, StoredFolder, StoredName } from "./store";

/**
 * The modes of each folder's directories and files. Photos can be read by the group, for a backup of the data directory.
 * Uploads are as relatives sent them, with where each was taken, so only Lantern's own user reads those.
 */
const MODES = {
  photos: { directory: 0o750, file: 0o640 },
  uploads: { directory: 0o700, file: 0o600 },
} as const;

/**
 * Which folder a name is in.
 *
 * @param name - The name.
 * @returns The folder.
 */
function areaOf(name: StoredName | StoredFolder): keyof typeof MODES {
  return name.startsWith("uploads/") ? "uploads" : "photos";
}

/**
 * A stored file's path on disk.
 *
 * SECURITY: names are checked as they're made (store.ts), and the path must still be inside its folder, never the folder
 * itself, which a removal would empty.
 *
 * @param name - The file or folder.
 * @param env - The environment, for APP_DATA_DIR (default /data).
 * @returns The absolute path.
 * @throws Error for a path outside the folder.
 */
export function diskPath(
  name: StoredName | StoredFolder,
  env: Readonly<Record<string, string | undefined>> = process.env,
): string {
  const root = path.resolve(env.APP_DATA_DIR ?? "/data");
  const file = path.resolve(root, name);
  const relative = path.relative(path.join(root, areaOf(name)), file);
  if (relative === "" || relative.startsWith("..") || path.isAbsolute(relative)) {
    throw new Error("Outside the photo directory.");
  }
  return file;
}

/**
 * The store on this server's disk. Every photo is written here first. Removing is for good either way: the disk keeps
 * nothing aside.
 *
 * @param env - The environment, for APP_DATA_DIR.
 * @returns The store.
 *
 * Side effects of its calls: files written and deleted under APP_DATA_DIR.
 */
export function diskStore(
  env: Readonly<Record<string, string | undefined>> = process.env,
): FileStore {
  const statOf = async (name: StoredName) => {
    const info = await orMissing(stat(diskPath(name, env)));
    if (!info?.isFile()) return null;
    const version = `${info.size.toString(16)}-${Math.floor(info.mtimeMs).toString(16)}`;
    return { size: info.size, version };
  };
  const erase = (target: StoredName | StoredFolder) =>
    rm(diskPath(target, env), { recursive: target.endsWith("/"), force: true });
  return {
    write: async (name, bytes) => {
      const target = diskPath(name, env);
      const modes = MODES[areaOf(name)];
      await mkdir(path.dirname(target), { recursive: true, mode: modes.directory });
      // Beside its name and then renamed, so a crash leaves only a `.partial`, which the next write replaces.
      const partial = `${target}.partial`;
      await writeFile(partial, bytes, { mode: modes.file });
      await rename(partial, target);
    },
    stat: statOf,
    read: async (name, { range = null, signal } = {}) => {
      signal?.throwIfAborted();
      const info = await statOf(name);
      if (info === null) return null;
      const { size } = info;
      // Streamed rather than read whole, since a clip may be 100 MB.
      const body = (part?: Part) =>
        onFirstRead(
          () =>
            Readable.toWeb(
              createReadStream(diskPath(name, env), part),
            ) as ReadableStream<Uint8Array>,
        );
      if (range === null) return { status: 200, size, body: body() };
      const part = rangeWithin(range, size);
      if (part === "unsatisfiable") return { status: 416, size };
      return { status: 206, ...part, size, body: body(part) };
    },
    readWhole: async (name) => {
      const bytes = await orMissing(readFile(diskPath(name, env)));
      return bytes === null ? null : new Uint8Array(bytes);
    },
    remove: erase,
    discard: erase,
  };
}

/**
 * What a call about a file answers, or null for one that isn't there. Any other error goes on: a disk that can't be read
 * says nothing about whether the photo exists.
 *
 * @param call - The call.
 * @returns Its answer, or null.
 * @throws The call's own error, unless it says there's no such file.
 */
async function orMissing<T>(call: Promise<T>): Promise<T | null> {
  try {
    return await call;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

/**
 * A stream that opens its source only once it's read. Next.js drops the body of an answer to a HEAD, or to a browser
 * that has left, without reading or cancelling it, and a file opened by then would stay open until the process stops.
 *
 * @param open - Opens the source.
 * @returns The stream; cancelling it closes the source, if it was opened.
 */
function onFirstRead(open: () => ReadableStream<Uint8Array>): ReadableStream<Uint8Array> {
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
  return new ReadableStream<Uint8Array>(
    {
      pull: async (controller) => {
        reader ??= open().getReader();
        const { done, value } = await reader.read();
        if (done) controller.close();
        else controller.enqueue(value);
      },
      cancel: (reason) => reader?.cancel(reason),
    },
    // Nothing ahead of a read: the usual mark of one chunk would open the source as the stream is made.
    { highWaterMark: 0 },
  );
}
