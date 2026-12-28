// photo.ts: a library photo read into its renditions and the date it was taken: sniffed by its bytes, a HEIC decoded
// to pixels in a thread of its own first, and every other format handed to sharp as it is.

import type { Temporal } from "@app/shared";
import { decodeHeic } from "./heic";
import { type Rendition, UnreadableImageError, makeRenditions, readExif } from "./process";
import { type PhotoType, sniffPhoto } from "./sniff";
import { takenAtFromExif } from "./taken-at";

/** A photo, read. */
export interface RenderedPhoto {
  readonly type: PhotoType;
  /** When it was taken, from its EXIF; null when it doesn't say. */
  readonly takenAt: Temporal.Instant | null;
  readonly display: Rendition;
  readonly thumb: Rendition;
}

/** What reading a photo needs besides its bytes. */
export interface RenderPhotoOptions {
  /** The HEIC decoding thread's script (`decodeHeic`). */
  readonly heicThread: URL;
  /** The household's zone, for a taken-at time recorded without an offset. */
  readonly timeZone: string;
  /** The square the display rendition fits (1600 px when not given). */
  readonly displaySize?: number;
}

/**
 * Reads a photo: its type, when it was taken, and its two renditions, upright and without metadata, so its GPS
 * position and the rest of its EXIF go no further than this function.
 *
 * Side effects: a HEIC starts a worker thread for its decoding (see `decodeHeic`).
 *
 * @param bytes - The file as Immich gave it: the original, or its preview.
 * @param options - The HEIC thread, the household's zone, and the display rendition's size.
 * @returns The photo, read.
 * @throws UnreadableImageError: `unsupported` for anything but JPEG, PNG, GIF, WebP, AVIF, or HEIC (checked before
 *   any decoding); `too_large` past 25 megapixels; `corrupt` for a truncated or corrupt file.
 */
export async function renderPhoto(
  bytes: Uint8Array,
  options: RenderPhotoOptions,
): Promise<RenderedPhoto> {
  // SECURITY: the bytes decide, never the name or type the file was sent with.
  const type = sniffPhoto(bytes.subarray(0, 64));
  if (type === null) {
    throw new UnreadableImageError(new Error("Not a photo Lantern reads"), "unsupported");
  }
  // A file whose header can't be read has no date, and its decoding below says why.
  const takenAt = takenAtFromExif(await readExif(bytes), options.timeZone);
  const source = type === "heic" ? await decodeHeic(bytes, { thread: options.heicThread }) : bytes;
  const renditions = await makeRenditions(source, { displaySize: options.displaySize });
  return { type, takenAt, ...renditions };
}
