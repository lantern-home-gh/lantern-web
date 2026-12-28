// media.ts: serving a photo's file (PHO): only a rendition the photo's row names, or a video's clip, only while the
// photo is neither hidden nor deleted, to anyone in the household, with a type from a fixed list.

import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { Readable } from "node:stream";
import { mediaKey, parseMediaKey, type MediaFormat } from "@app/shared";
import type { Db } from "../db";
import { NotFoundError } from "../errors";
import { resolvePhotoPath } from "../files/photos";
import { authorize, can } from "../permissions";
import type { Principal } from "../principal";

/** The only types a media response may have, by format. */
const CONTENT_TYPES: Readonly<Record<MediaFormat, string>> = {
  webp: "image/webp",
  png: "image/png",
  mp4: "video/mp4",
};

/** A slice of a file: its first and last bytes' offsets, both included, as HTTP's ranges count them. */
export interface ByteRange {
  readonly start: number;
  readonly end: number;
}

/** A file ready to send. */
export interface OpenedMedia {
  readonly contentType: string;
  readonly size: number;
  /** Changes when the file does. */
  readonly etag: string;
  /**
   * Opens the file, or only a slice of it, streamed from the disk rather than read whole, since a clip may be 100 MB;
   * called only when the body is sent, not for a 304.
   */
  readonly open: (range?: ByteRange) => ReadableStream<Uint8Array>;
}

/**
 * Finds a photo's file for a media key.
 *
 * @param db - The database client.
 * @param principal - Anyone in the household, the contributor included, or a display (`household.read`).
 * @param key - The media key.
 * @returns The file's type, size, and ETag, and a way to open it.
 * @throws ForbiddenError for a principal that can't read the household; NotFoundError for a key that isn't one of
 *   a photo's renditions or a video's clip, a missing, deleted, hidden, or unprocessed photo, or a missing file.
 */
export async function openMedia(db: Db, principal: Principal, key: string): Promise<OpenedMedia> {
  authorize(principal, "household.read");
  const parsed = parseMediaKey(key);
  if (parsed === null) throw new NotFoundError("There is no such picture.");
  const photo = await db.photo.findFirst({ where: { id: parsed.id } });
  // A missing row has no deletedAt of null, so this covers missing, deleted, and hidden; a photo the sync couldn't
  // render has no files to serve.
  if (photo?.deletedAt !== null || photo.hidden || photo.status !== "ready") {
    throw new NotFoundError("There is no such picture.");
  }
  // A recipe's photo is a household record's (MEAL-3), and so is a list comment's link preview (LST-13), which the
  // contributor doesn't read (APP-5, #629); the library's photos are everyone's.
  if ((photo.source === "recipe" || photo.source === "link") && !can(principal, "records.read")) {
    throw new NotFoundError("There is no such picture.");
  }
  // Only the renditions the row names, and a short video's clip beside them (PHO-7): an original kept for M6 isn't
  // served through this route.
  const clip = photo.kind === "video" && key === mediaKey(photo.id, "clip", "mp4");
  if (key !== photo.displayKey && key !== photo.thumbKey && !clip) {
    throw new NotFoundError("There is no such picture.");
  }
  return openPhotoFile(key);
}

/**
 * Opens a photo's file by its media key, once the caller has decided it may be sent: for `openMedia`, and for a
 * linked household's fetch of a shared photo (LNK-2).
 *
 * @param key - The media key, one the photo's row names.
 * @returns The file's type, size, and ETag, and a way to open it.
 * @throws NotFoundError for a malformed key or a missing file.
 */
export async function openPhotoFile(key: string): Promise<OpenedMedia> {
  const parsed = parseMediaKey(key);
  if (parsed === null) throw new NotFoundError("There is no such picture.");
  const file = resolvePhotoPath(key);
  const info = await stat(file).catch(() => null);
  if (!info?.isFile()) throw new NotFoundError("The picture's file is missing.");
  return {
    contentType: CONTENT_TYPES[parsed.format],
    size: info.size,
    etag: `"${info.size.toString(16)}-${Math.floor(info.mtimeMs).toString(16)}"`,
    open: (range) => Readable.toWeb(createReadStream(file, range)) as ReadableStream<Uint8Array>,
  };
}
