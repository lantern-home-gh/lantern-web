// photos.ts: photo files on disk (PHO): `$APP_DATA_DIR/photos/<id>/<key>`, written atomically and readable only by
// Lantern. pg_dump doesn't include them, so backups copy the data directory too (docs/guide/restore.md).

import { mkdir, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { parseMediaKey } from "@app/shared";

/** Directories: the owner reads and writes, its group reads; nobody else. */
const DIRECTORY_MODE = 0o750;
/** Files: the owner reads and writes, its group reads. */
const FILE_MODE = 0o640;

/** A file to store: its media key and its bytes. */
export interface PhotoFile {
  readonly key: string;
  readonly bytes: Uint8Array;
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
 * The path of a photo's file, from its key.
 *
 * SECURITY: the key must parse as `<UUIDv7>.<rendition>.<format>`, and the result must still be inside the photo
 * directory, so no key, however it was made, reaches another file.
 *
 * @param key - The media key.
 * @param env - The environment.
 * @returns The absolute path.
 * @throws Error for a key that doesn't parse, or a path outside the directory.
 */
export function resolvePhotoPath(
  key: string,
  env: Readonly<Record<string, string | undefined>> = process.env,
): string {
  const parsed = parseMediaKey(key);
  if (parsed === null) throw new Error("Not a media key.");
  const root = path.resolve(photoDirectory(env));
  const file = path.resolve(root, parsed.id, key);
  const relative = path.relative(root, file);
  if (relative.startsWith("..") || path.isAbsolute(relative)) {
    throw new Error("Outside the photo directory.");
  }
  return file;
}

/**
 * Writes a photo's files. Each is written beside its final name as `.partial` and then renamed, so a reader never
 * sees half a file, and a crash leaves only a `.partial` that the next write replaces.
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
  for (const file of files) {
    const target = resolvePhotoPath(file.key, env);
    await mkdir(path.dirname(target), { recursive: true, mode: DIRECTORY_MODE });
    const partial = `${target}.partial`;
    await writeFile(partial, file.bytes, { mode: FILE_MODE });
    await rename(partial, target);
  }
}

/**
 * Removes a photo's files, if any.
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
  // Through a key, so the id is checked like every other path.
  const directory = path.dirname(resolvePhotoPath(`${id}.thumb.webp`, env));
  await rm(directory, { recursive: true, force: true });
}
