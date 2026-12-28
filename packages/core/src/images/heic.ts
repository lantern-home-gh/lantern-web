// heic.ts: a HEIC decoded to RGBA pixels in a worker thread of its own, within the pixel limit and a time limit, so
// libheif-js's memory is handed back after every photo and a file that hangs the decoder can't hold up the queue.

import { Worker } from "node:worker_threads";
import { MAX_INPUT_PIXELS, UnreadableImageError } from "./process";

// The messages to and from the thread live here, not in the thread's file: importing that file, even for its types,
// would bring libheif-js's declarations into every program that imports this one.

/** What the thread is asked: the file, and the most pixels it may decode. */
export interface HeicRequest {
  readonly bytes: Uint8Array;
  readonly maxPixels: number;
}

/** What it answers: the pixels, or why there are none. */
export type HeicResponse =
  | {
      readonly ok: true;
      readonly width: number;
      readonly height: number;
      readonly data: Uint8Array;
    }
  | { readonly ok: false; readonly reason: "too_large" | "corrupt" };

/** Decoded pixels: RGBA, row by row, four bytes a pixel. */
export interface Pixels {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8Array;
}

/** How long a decode may take before its thread is terminated: a 12-megapixel photo takes about 0.3 s. */
const DECODE_TIMEOUT_MS = 30_000;

/** Where the decoding thread is, and the limits it runs under. */
export interface DecodeHeicOptions {
  /**
   * The thread's script: `heic-thread.ts` beside this file when running from the source, or its bundled copy in the
   * worker image. It is passed in because a bundle has no source file to find from here.
   */
  readonly thread: URL;
  /** The most pixels the image may have (25 megapixels, as for every format). */
  readonly maxPixels?: number;
  /** How long the decode may take. */
  readonly timeoutMs?: number;
}

/**
 * Decodes a HEIC's primary image, upright: libheif applies the file's own rotation, mirroring, and crop. The EXIF
 * orientation a HEIC may also carry is ignored, as the HEIF standard requires, so nothing turns twice.
 *
 * Side effects: starts a worker thread, and terminates it before returning.
 *
 * @param bytes - The file, already sniffed as HEIC.
 * @param options - The thread and its limits.
 * @returns The pixels.
 * @throws UnreadableImageError: `too_large` past the pixel limit (checked before decoding), `corrupt` for a file
 *   libheif can't parse or decode, or one that takes longer than the time limit.
 */
export async function decodeHeic(bytes: Uint8Array, options: DecodeHeicOptions): Promise<Pixels> {
  const thread = new Worker(options.thread);
  try {
    const response = await new Promise<HeicResponse>((resolve, reject) => {
      const timer = setTimeout(() => {
        reject(new UnreadableImageError(new Error("HEIC decoding timed out"), "corrupt"));
      }, options.timeoutMs ?? DECODE_TIMEOUT_MS);
      thread.once("message", (message: HeicResponse) => {
        clearTimeout(timer);
        resolve(message);
      });
      thread.once("error", (error) => {
        clearTimeout(timer);
        reject(new UnreadableImageError(error, "corrupt"));
      });
      thread.once("exit", () => {
        clearTimeout(timer);
        reject(new UnreadableImageError(new Error("The HEIC thread exited"), "corrupt"));
      });
      thread.postMessage({
        bytes,
        maxPixels: options.maxPixels ?? MAX_INPUT_PIXELS,
      } satisfies HeicRequest);
    });
    if (!response.ok) {
      throw new UnreadableImageError(new Error(`libheif: ${response.reason}`), response.reason);
    }
    return { width: response.width, height: response.height, data: response.data };
  } finally {
    await thread.terminate();
  }
}
