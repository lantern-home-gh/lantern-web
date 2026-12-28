// heic-thread.ts: a worker thread that decodes one HEIC to RGBA pixels with libheif-js, for `decodeHeic`, which
// terminates it after each photo so the WebAssembly memory goes with it.

// libheif-js's heap grows to fit the largest image it has decoded and never shrinks: a 12-megapixel photo leaves a
// process about 130 MiB larger, while a terminated thread hands it all back (docs/decisions/586-heic.md). The thread
// imports only node:worker_threads and libheif-js (and types), so it runs as it is from the source in tests and from
// the worker's bundle in the image.

import { parentPort } from "node:worker_threads";
import libheif from "libheif-js/wasm-bundle";
import type { HeicRequest, HeicResponse } from "./heic";

/**
 * Decodes the file's primary image, refusing one over the pixel limit before any decoding.
 *
 * @param request - The file and the limit.
 * @returns The pixels, or the reason.
 */
async function decode(request: HeicRequest): Promise<HeicResponse> {
  const images = new libheif.HeifDecoder().decode(request.bytes);
  const image = images.find((candidate) => candidate.is_primary()) ?? images[0];
  if (image === undefined) return { ok: false, reason: "corrupt" };
  const width = image.get_width();
  const height = image.get_height();
  if (width * height > request.maxPixels) return { ok: false, reason: "too_large" };
  const data = new Uint8ClampedArray(width * height * 4);
  const decoded = await new Promise<boolean>((resolve) => {
    image.display({ data, width, height }, (result) => {
      resolve(result !== null);
    });
  });
  if (!decoded) return { ok: false, reason: "corrupt" };
  return { ok: true, width, height, data: new Uint8Array(data.buffer) };
}

parentPort?.once("message", (request: HeicRequest) => {
  decode(request).then(
    (response) => {
      parentPort?.postMessage(response, response.ok ? [response.data.buffer as ArrayBuffer] : []);
    },
    () => {
      parentPort?.postMessage({ ok: false, reason: "corrupt" } satisfies HeicResponse);
    },
  );
});
