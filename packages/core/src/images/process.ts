// process.ts: a picture re-encoded into Lantern's two renditions with sharp, loaded on first use, from its file or,
// for a HEIC, from the pixels libheif-js decoded.

// Decoding is where untrusted bytes are dangerous, so it runs within limits: 25 megapixels, the first frame only, and a
// failure on any decoding error; one image at a time, so a Pi-sized server is never decoding several large photos at
// once. The output carries no metadata (no EXIF, no GPS), is upright, and is WebP, whatever came in
// (docs/decisions/240-image-pipeline.md).

import type SharpModule from "sharp";

type Sharp = typeof SharpModule;

/** The most pixels an input may have: past this, sharp refuses before decoding (a 30000×30000 "bomb" is 900 M). */
export const MAX_INPUT_PIXELS = 25_000_000;

/** A rendition's file and size. */
export interface Rendition {
  readonly bytes: Uint8Array;
  readonly width: number;
  readonly height: number;
}

/** Why a picture can't be read: a format Lantern doesn't take, too many pixels, or a truncated or corrupt file. */
export type UnreadableReason = "unsupported" | "too_large" | "corrupt";

/** A picture that couldn't or wouldn't be decoded. */
export class UnreadableImageError extends Error {
  /**
   * Creates the error.
   *
   * @param cause - The decoder's error.
   * @param reason - Why, as a code.
   */
  constructor(
    cause: unknown,
    readonly reason: UnreadableReason = "corrupt",
  ) {
    super("The picture can't be read.", { cause });
    this.name = "UnreadableImageError";
  }
}

/** Pixels already decoded, RGBA, as `decodeHeic` gives them. */
export interface RawPicture {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8Array;
}

/** A recipe photo's display rendition fits a square this size; a library photo's follows the displays (PHO-2). */
const RECIPE_DISPLAY_SIZE = 1600;

let loaded: Promise<Sharp> | null = null;

/**
 * sharp, loaded on first use and set up once: no operation cache (each image is seen once) and one libvips thread.
 *
 * @returns The module.
 */
function loadSharp(): Promise<Sharp> {
  loaded ??= import("sharp").then((module) => {
    module.default.cache(false);
    module.default.concurrency(1);
    return module.default;
  });
  return loaded;
}

/**
 * A picture's EXIF block, read from its header without decoding it: a HEIC's too, though sharp can't decode one.
 *
 * @param bytes - The picture's file.
 * @returns The block as it is in the file, or undefined when there is none or the header can't be read.
 */
export async function readExif(bytes: Uint8Array): Promise<Uint8Array | undefined> {
  const sharp = await loadSharp();
  try {
    return (await sharp(bytes).metadata()).exif;
  } catch {
    return undefined;
  }
}

/** The end of the queue of images waiting to be processed: one at a time. */
let queue: Promise<unknown> = Promise.resolve();

/**
 * Runs a job after the ones before it.
 *
 * @param job - The job.
 * @returns Its result.
 */
function oneAtATime<T>(job: () => Promise<T>): Promise<T> {
  const run = queue.then(job, job);
  queue = run.catch(() => undefined);
  return run;
}

/**
 * The renditions of a picture: `display` fits within a square (1600×1600 unless told otherwise; never enlarged), WebP
 * at quality 80; `thumb` is 480×360, cropped to the most interesting part, WebP at quality 75. Both are upright (EXIF
 * orientation applied to a file; pixels are upright already) and carry no metadata.
 *
 * @param source - The picture's file, already sniffed as a type sharp decodes, or its decoded pixels.
 * @param options - The display rendition's size.
 * @param options.displaySize - The square the display rendition fits, in pixels.
 * @returns The two renditions.
 * @throws UnreadableImageError: `too_large` over the pixel limit, `corrupt` for a truncated or corrupt picture.
 */
export async function makeRenditions(
  source: Uint8Array | RawPicture,
  options: { readonly displaySize?: number } = {},
): Promise<{ readonly display: Rendition; readonly thumb: Rendition }> {
  const sharp = await loadSharp();
  const size = options.displaySize ?? RECIPE_DISPLAY_SIZE;
  return oneAtATime(async () => {
    const input = () =>
      source instanceof Uint8Array
        ? sharp(source, {
            limitInputPixels: MAX_INPUT_PIXELS,
            failOn: "error",
            animated: false,
          }).rotate()
        : sharp(source.data, {
            raw: { width: source.width, height: source.height, channels: 4 },
            limitInputPixels: MAX_INPUT_PIXELS,
          });
    try {
      const display = await input()
        .resize({ width: size, height: size, fit: "inside", withoutEnlargement: true })
        .webp({ quality: 80 })
        .toBuffer({ resolveWithObject: true });
      const thumb = await input()
        .resize({ width: 480, height: 360, fit: "cover", position: sharp.strategy.attention })
        .webp({ quality: 75 })
        .toBuffer({ resolveWithObject: true });
      return {
        display: {
          bytes: new Uint8Array(display.data),
          width: display.info.width,
          height: display.info.height,
        },
        thumb: {
          bytes: new Uint8Array(thumb.data),
          width: thumb.info.width,
          height: thumb.info.height,
        },
      };
    } catch (error) {
      // sharp says which limit it hit only in its message.
      const tooLarge = error instanceof Error && error.message.includes("pixel limit");
      throw new UnreadableImageError(error, tooLarge ? "too_large" : "corrupt");
    }
  });
}
