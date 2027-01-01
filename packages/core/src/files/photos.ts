// photos.ts: a photo's files: written together, removed together, and found in the store its row names. Backups copy
// the data directory too, since pg_dump doesn't include them (docs/guide/restore.md).

import path from "node:path";
import { parseMediaKey } from "@app/shared";
import type { PhotoStorage } from "../generated/prisma/client";
import { diskOrBucket, getBucket, UNSET_BUCKET } from "./bucket-store";
import { diskPath, diskStore } from "./disk-store";
import { photoFolder, photoName, type FileStore } from "./store";

/** A file to store: its media key and its bytes. */
export interface PhotoFile {
  readonly key: string;
  readonly bytes: Uint8Array;
}

/**
 * The store that has the files of a photo, or of a relative's upload, from its row. A photo Immich or a linked household
 * has may still have files from before it was marked so, and those are on the disk.
 *
 * A row is no proof of where its file is. One on the disk can be in the bucket since an older database was restored, and
 * one in the bucket can be on the disk since someone put it back. So both are looked in for either.
 *
 * @param storage - The row's `storage`. Read it before the row is deleted: nothing else says where the files are.
 * @param env - The environment, for APP_DATA_DIR and APP_S3_*.
 * @returns The store.
 */
export function photoStore(
  storage: PhotoStorage,
  env: Readonly<Record<string, string | undefined>> = process.env,
): FileStore {
  switch (storage) {
    case "local": {
      const bucket = getBucket(env);
      return bucket === null ? diskStore(env) : diskOrBucket(diskStore(env), bucket.store);
    }
    case "bucket":
      return diskOrBucket(diskStore(env), getBucket(env)?.store ?? UNSET_BUCKET);
    case "immich":
    case "linked":
      return diskStore(env);
  }
}

/**
 * Where photos go: `photos/` under APP_DATA_DIR (default /data), beside the backups.
 *
 * @param env - The environment.
 * @returns The directory.
 */
export function photoDirectory(
  env: Readonly<Record<string, string | undefined>> = process.env,
): string {
  return path.join(env.APP_DATA_DIR ?? "/data", "photos");
}

/**
 * The path of a photo's file on this server's disk, from its key.
 *
 * @param key - The media key.
 * @param env - The environment.
 * @returns The absolute path.
 * @throws Error for a key that doesn't parse.
 */
export function resolvePhotoPath(
  key: string,
  env: Readonly<Record<string, string | undefined>> = process.env,
): string {
  return diskPath(photoName(key), env);
}

/**
 * Writes a photo's files on this server's disk, where every new photo starts. Each is whole or not there.
 *
 * @param id - The photo's id; every key must belong to it.
 * @param files - The renditions.
 * @param env - The environment.
 * @throws Error for a key that isn't the photo's.
 *
 * Side effects: creates `photos/<id>/` and writes the files.
 */
export async function writePhotoFiles(
  id: string,
  files: readonly PhotoFile[],
  env: Readonly<Record<string, string | undefined>> = process.env,
): Promise<void> {
  for (const file of files) {
    if (parseMediaKey(file.key)?.id !== id) {
      throw new Error(`${file.key} isn't a key for photo ${id}.`);
    }
  }
  const store = diskStore(env);
  for (const file of files) await store.write(photoName(file.key), file.bytes);
}

/**
 * Removes a photo's files from this server's disk, if any. For a photo that may be elsewhere, ask {@link photoStore}.
 *
 * @param id - The photo's id.
 * @param env - The environment.
 *
 * Side effects: deletes `photos/<id>/`.
 */
export async function removePhotoFiles(
  id: string,
  env: Readonly<Record<string, string | undefined>> = process.env,
): Promise<void> {
  await diskStore(env).remove(photoFolder(id));
}

/**
 * Takes back the files {@link writePhotoFiles} wrote for a photo whose row was then never saved. Never fails, since the
 * error that led here is the one to tell. The nightly purge takes what's left.
 *
 * @param id - The photo's id.
 * @param env - The environment.
 *
 * Side effects: deletes `photos/<id>/` for good.
 */
export async function discardPhotoFiles(
  id: string,
  env: Readonly<Record<string, string | undefined>> = process.env,
): Promise<void> {
  await diskStore(env)
    .discard(photoFolder(id))
    .catch(() => undefined);
}
