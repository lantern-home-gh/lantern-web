// media.ts: the address of a photo's file (PHO): `<photo id>.<rendition>.<format>`, built only from a server-made
// UUIDv7, so a key can never name a path outside the photo directory.

import * as z from "zod";

/**
 * The sizes a photo is kept in: the one screens show, a small one for lists and grids, and, for a short video (PHO-7),
 * the clip itself, beside the two stills of its poster.
 */
export const MEDIA_RENDITIONS = ["display", "thumb", "clip"] as const;

/** The formats a rendition is stored in; PNG only for the demo's generated placeholders, and MP4 only for a clip. */
export const MEDIA_FORMATS = ["webp", "png", "mp4"] as const;

export type MediaRendition = (typeof MEDIA_RENDITIONS)[number];
export type MediaFormat = (typeof MEDIA_FORMATS)[number];

// A still is WebP or PNG and a clip is MP4, never the other way round.
const KEY =
  /^([0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})\.(?:(display|thumb)\.(webp|png)|(clip)\.(mp4))$/;

/** A media key: lowercase UUIDv7, a rendition, and a format, nothing else. */
export const mediaKeySchema = z.string().max(64).regex(KEY);

/** Path parameters of GET /media/:key. */
export const mediaParamsSchema = z.object({ key: mediaKeySchema });

/**
 * A media key's parts.
 *
 * @param key - The key.
 * @returns Its photo id, rendition, and format; null for anything that isn't a key.
 */
export function parseMediaKey(key: string): {
  readonly id: string;
  readonly rendition: MediaRendition;
  readonly format: MediaFormat;
} | null {
  const match = KEY.exec(key);
  if (match === null) return null;
  return {
    id: match[1] ?? "",
    rendition: (match[2] ?? match[4]) as MediaRendition,
    format: (match[3] ?? match[5]) as MediaFormat,
  };
}

/**
 * The key for a photo's rendition.
 *
 * @param id - The photo's id, a UUIDv7 the server made.
 * @param rendition - Which size.
 * @param format - The file's format.
 * @returns The key.
 */
export function mediaKey(id: string, rendition: MediaRendition, format: MediaFormat): string {
  return `${id}.${rendition}.${format}`;
}

/**
 * A rendition's same-origin address, for an `<img src>`.
 *
 * @param key - The media key.
 * @returns `/api/v1/media/<key>`.
 */
export function mediaUrl(key: string): string {
  return `/api/v1/media/${key}`;
}
