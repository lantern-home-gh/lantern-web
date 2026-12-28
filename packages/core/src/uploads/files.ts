// files.ts: the files relatives upload, kept under `$APP_DATA_DIR/uploads/` until an adult approves or declines them:
// their names, written whole, read back, and removed.

import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import type { PhotoType } from "../images/sniff";

/** A stored upload's name: its id, and the extension its bytes say. Nothing else is ever opened. */
const FILE_NAME = /^[0-9a-f-]{36}\.(?:jpg|png|gif|webp|avif|heic)$/;

/** The extension and media type of each kind of photo. */
const KINDS: Readonly<
  Record<PhotoType, { readonly extension: string; readonly mimeType: string }>
> = {
  jpeg: { extension: "jpg", mimeType: "image/jpeg" },
  png: { extension: "png", mimeType: "image/png" },
  gif: { extension: "gif", mimeType: "image/gif" },
  webp: { extension: "webp", mimeType: "image/webp" },
  avif: { extension: "avif", mimeType: "image/avif" },
  heic: { extension: "heic", mimeType: "image/heic" },
};

/**
 * A stored upload's name and media type.
 *
 * @param id - The upload's id.
 * @param type - What its bytes say it is.
 * @returns Its file name and media type.
 */
export function uploadFile(id: string, type: PhotoType): { name: string; mimeType: string } {
  const kind = KINDS[type];
  return { name: `${id}.${kind.extension}`, mimeType: kind.mimeType };
}

/**
 * Where a stored upload lives.
 *
 * @param name - Its stored name.
 * @param env - The environment, for APP_DATA_DIR.
 * @returns Its path under `uploads/`.
 * @throws Error for a name that isn't one uploadFile makes.
 */
export function uploadFilePath(
  name: string,
  env: Readonly<Record<string, string | undefined>> = process.env,
): string {
  if (!FILE_NAME.test(name)) throw new Error(`${name} isn't an upload's file.`);
  return path.join(env.APP_DATA_DIR ?? "/data", "uploads", name);
}

/**
 * Stores an upload's file, written beside its name and then renamed, so nothing reads half of one.
 *
 * Side effects: creates `uploads/` and writes the file, readable by the app's user only.
 *
 * @param name - The stored name.
 * @param bytes - The file.
 * @param env - The environment.
 */
export async function writeUploadFile(
  name: string,
  bytes: Uint8Array,
  env: Readonly<Record<string, string | undefined>> = process.env,
): Promise<void> {
  const target = uploadFilePath(name, env);
  await mkdir(path.dirname(target), { recursive: true, mode: 0o700 });
  const partial = `${target}.partial`;
  await writeFile(partial, bytes, { mode: 0o600 });
  await rename(partial, target);
}

/**
 * Reads an upload's file.
 *
 * @param name - The stored name.
 * @param env - The environment.
 * @returns The file, or null when it is gone.
 */
export async function readUploadFile(
  name: string,
  env: Readonly<Record<string, string | undefined>> = process.env,
): Promise<Uint8Array | null> {
  try {
    return new Uint8Array(await readFile(uploadFilePath(name, env)));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

/**
 * Removes an upload's file once it's decided.
 *
 * Side effects: deletes the file, if there is one.
 *
 * @param name - The stored name.
 * @param env - The environment.
 */
export async function removeUploadFile(
  name: string,
  env: Readonly<Record<string, string | undefined>> = process.env,
): Promise<void> {
  await rm(uploadFilePath(name, env), { force: true });
}
