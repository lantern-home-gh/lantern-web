// photos.ts: library photo rows to the wire. A photo's addresses go out only once it is ready; one that failed to
// render has none.

import {
  PHOTO_ERROR_CODES,
  mediaKey,
  mediaUrl,
  type Photo,
  type PhotoErrorCode,
} from "@app/shared";
import type { Prisma } from "../generated/prisma/client";
import { toInstant } from "./dates";

type PhotoRow = Prisma.PhotoGetPayload<object>;

/**
 * Why a failed photo failed, as a code the wire knows; a stored code from a later version reads as `corrupt`.
 *
 * @param row - The row.
 * @returns The code, or null for a photo that didn't fail.
 */
function errorOf(row: PhotoRow): PhotoErrorCode | null {
  if (row.status !== "failed") return null;
  return PHOTO_ERROR_CODES.find((code) => code === row.error) ?? "corrupt";
}

/**
 * A library photo on the wire.
 *
 * @param row - The `photo` row: one from Immich.
 * @returns The photo.
 * @throws Error for a recipe's photo, which is never in the library.
 */
export function toPhoto(row: PhotoRow): Photo {
  if (row.source === "recipe" || row.source === "picture" || row.source === "link") {
    throw new Error("A recipe's photo, a picture, or a link preview's isn't a library photo.");
  }
  const ready = row.status === "ready";
  return {
    id: row.id,
    status: row.status,
    error: errorOf(row),
    source: row.source,
    caption: row.caption,
    takenAt: row.takenAt === null ? null : toInstant(row.takenAt),
    createdAt: toInstant(row.createdAt),
    width: row.width,
    height: row.height,
    displayUrl: ready ? mediaUrl(row.displayKey) : null,
    thumbUrl: ready ? mediaUrl(row.thumbKey) : null,
    kind: row.kind,
    clipUrl: ready && row.kind === "video" ? mediaUrl(mediaKey(row.id, "clip", "mp4")) : null,
    durationMs: row.kind === "video" ? row.durationMs : null,
    hidden: row.hidden,
  };
}
