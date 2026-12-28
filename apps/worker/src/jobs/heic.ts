// heic.ts: where the worker's image jobs find the HEIC decoding thread.

/**
 * The HEIC decoder's thread: `heic-thread.mjs`, bundled beside the worker's own bundle (apps/worker/build.ts), in the
 * image and in the local stack alike.
 */
export const HEIC_THREAD = new URL("./heic-thread.mjs", import.meta.url);
