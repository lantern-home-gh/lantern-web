// files.ts: the files relatives upload, kept under `$APP_DATA_DIR/uploads/` until an adult approves or declines them:
// their names, written whole, read back, and removed.

import { diskPath, diskStore } from "../files/disk-store";
import { uploadName } from "../files/store";
import type { PhotoType } from "../images/sniff";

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
 * Where a stored upload lives on this server's disk.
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
  return diskPath(uploadName(name), env);
}

/**
 * Stores an upload's file, whole or not at all.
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
  await diskStore(env).write(uploadName(name), bytes);
}

/**
 * Reads an upload's file.
 *
 * @param name - The stored name.
 * @param env - The environment.
 * @returns The file, or null when it is gone.
 * @throws The disk's error for a file that can't be read, which doesn't mean it's gone.
 */
export async function readUploadFile(
  name: string,
  env: Readonly<Record<string, string | undefined>> = process.env,
): Promise<Uint8Array | null> {
  return diskStore(env).readWhole(uploadName(name));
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
  await diskStore(env).remove(uploadName(name));
}

/**
 * Takes back the file of an upload whose row was never saved. Never fails, since the error that led here is the one to
 * tell.
 *
 * Side effects: deletes the file for good, if there is one.
 *
 * @param name - The stored name.
 * @param env - The environment.
 */
export async function discardUploadFile(
  name: string,
  env: Readonly<Record<string, string | undefined>> = process.env,
): Promise<void> {
  await diskStore(env)
    .discard(uploadName(name))
    .catch(() => undefined);
}
