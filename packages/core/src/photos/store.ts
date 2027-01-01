// store.ts: keeping a recipe's photo or an uploaded picture: the bytes are sniffed, re-encoded into the two
// renditions, written to disk, and only then recorded, so a row never names files that aren't there.

// Called after the caller has authorized the write, never inside a serializable transaction (it does file work that
// mustn't be retried).

import { mediaKey } from "@app/shared";
import type { Db } from "../db";
import { removePhotoFiles, writePhotoFiles } from "../files/photos";
import { uuidv7 } from "../ids";
import { makeRenditions } from "../images/process";
import { sniffImage } from "../images/sniff";
import { assertRoom } from "../storage/limit";

/** Why a photo couldn't be kept. */
export type PhotoStoreFailure = "not_image" | "unreadable" | "disk_full" | "not_writable";

/** A photo that couldn't be kept. */
export class PhotoStoreError extends Error {
  /**
   * Creates the error.
   *
   * @param code - Why.
   * @param message - What happened, for the logs.
   * @param options - The underlying error.
   */
  constructor(
    readonly code: PhotoStoreFailure,
    message: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = "PhotoStoreError";
  }
}

/** A kept photo, as a recipe or a member refers to it. */
export interface StoredPhoto {
  readonly id: string;
  readonly displayKey: string;
  readonly thumbKey: string;
  readonly width: number;
  readonly height: number;
}

/**
 * Keeps a recipe's photo.
 *
 * @param db - The database client (not a serializable transaction).
 * @param bytes - The downloaded file, untrusted.
 * @param options - Where it came from and, for tests, the renderer.
 * @param options.sourceRef - The image's address on the recipe site.
 * @param options.render - For tests: makes the renditions.
 * @returns The photo.
 * @throws PhotoStoreError, as {@link storePhoto}.
 *
 * Side effects: writes `photos/<id>/` and a `photo` row with `source: recipe`; removes the files if the row fails.
 */
export function storeRecipePhoto(
  db: Db,
  bytes: Uint8Array,
  options: {
    readonly sourceRef: string | null;
    readonly render?: typeof makeRenditions;
  },
): Promise<StoredPhoto> {
  return storePhoto(db, bytes, {
    source: "recipe",
    sourceRef: options.sourceRef,
    render: options.render,
  });
}

/**
 * Keeps a picture Lantern was sent rather than one it fetched: a recipe's photo, or an avatar a member uploaded
 * (PHO-1, `docs/decisions/1977-avatar-uploads.md`).
 *
 * @param db - The database client (not a serializable transaction).
 * @param bytes - The file, untrusted.
 * @param options - What the photo is, and how it's made.
 * @param options.source - `recipe`, `picture` for an uploaded avatar, which only `pictureFor` and a member read, or
 *   `link` for a link preview's (LST-13).
 * @param options.sourceRef - Where it came from (the image's address on its site), or null.
 * @param options.uploaded - Whether a person sent it, so it counts toward the storage limit and is refused past it. Off
 *   by default, for what Lantern fetches itself.
 * @param options.displaySize - The square the display rendition fits; 1600 px when not given.
 * @param options.render - For tests: makes the renditions.
 * @param options.env - The environment, for the photo directory and the limit.
 * @returns The photo.
 * @throws PhotoStoreError: `not_image` for anything but JPEG, PNG, GIF, WebP, or AVIF (checked before any decoding);
 *   `unreadable` for a picture sharp refuses; `disk_full` or `not_writable` when the files can't be written.
 *   StorageFullError for an upload past the storage limit.
 *
 * Side effects: writes `photos/<id>/` and a `photo` row; removes the files if the row fails.
 */
export async function storePhoto(
  db: Db,
  bytes: Uint8Array,
  options: {
    readonly source: "recipe" | "picture" | "link";
    readonly sourceRef?: string | null;
    readonly uploaded?: boolean;
    readonly displaySize?: number;
    readonly render?: typeof makeRenditions;
    readonly env?: Readonly<Record<string, string | undefined>>;
  },
): Promise<StoredPhoto> {
  // SECURITY: the bytes decide, never the server's Content-Type; SVG, HTML, and the rest never reach the decoder.
  if (sniffImage(bytes.subarray(0, 64)) === null) {
    throw new PhotoStoreError("not_image", "The file isn't a picture.");
  }
  let renditions: Awaited<ReturnType<typeof makeRenditions>>;
  try {
    renditions = await (options.render ?? makeRenditions)(bytes, {
      displaySize: options.displaySize,
    });
  } catch (error) {
    throw new PhotoStoreError("unreadable", "The picture can't be read.", { cause: error });
  }
  const id = uuidv7();
  const displayKey = mediaKey(id, "display", "webp");
  const thumbKey = mediaKey(id, "thumb", "webp");
  try {
    await writePhotoFiles(
      id,
      [
        { key: displayKey, bytes: renditions.display.bytes },
        { key: thumbKey, bytes: renditions.thumb.bytes },
      ],
      options.env,
    );
  } catch (error) {
    await removePhotoFiles(id, options.env).catch(() => undefined);
    const { code } = error as NodeJS.ErrnoException;
    if (code === "ENOSPC") {
      throw new PhotoStoreError("disk_full", "The disk is full.", { cause: error });
    }
    if (code === "EACCES" || code === "EPERM") {
      throw new PhotoStoreError("not_writable", "Lantern can't write to its photo directory.", {
        cause: error,
      });
    }
    throw error;
  }
  const photo = {
    id,
    displayKey,
    thumbKey,
    width: renditions.display.width,
    height: renditions.display.height,
  };
  // For storage usage (PHO-6), as the Immich sync records it for each photo, and the limit.
  const size = renditions.display.bytes.length + renditions.thumb.bytes.length;
  const uploaded = options.uploaded ?? false;
  try {
    await db.$transaction(async (tx) => {
      if (uploaded) await assertRoom(tx, size, options.env);
      await tx.photo.create({
        data: {
          ...photo,
          source: options.source,
          bytes: size,
          sourceRef: options.sourceRef?.slice(0, 2048) ?? null,
          uploaded,
        },
      });
    });
  } catch (error) {
    await removePhotoFiles(id, options.env).catch(() => undefined);
    throw error;
  }
  return photo;
}
