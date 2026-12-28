// download.ts: fetching the one image a recipe page names, through the SSRF guard like the page itself, with tighter
// limits: 8 seconds and 15 MB. The bytes are returned untrusted; the store sniffs and re-encodes them.

import {
  classifyFetchError,
  codeForStatus,
  type FetchFailure,
  type StatusFailure,
} from "../net/fetch-errors";
import { allowedPrivateHosts, createGuardedFetch } from "../net/guarded-fetch";
import { BodyTooLargeError, readCappedBytes } from "../net/read-body";

/** Why an image couldn't be downloaded. */
export type ImageDownloadFailure = FetchFailure | StatusFailure | "invalid_link" | "too_large";

/** An image that couldn't be downloaded. */
export class ImageDownloadError extends Error {
  /**
   * Creates the error.
   *
   * @param code - Why.
   * @param message - What happened, for the logs.
   */
  constructor(
    readonly code: ImageDownloadFailure,
    message: string,
  ) {
    super(message);
    this.name = "ImageDownloadError";
  }
}

export interface ImageDownloadOptions {
  /** For tests: the fetch to use; the guarded fetch by default. */
  readonly fetch?: typeof fetch;
  /** Hosts allowed to resolve to private addresses (APP_ALLOW_PRIVATE_FETCH). */
  readonly allowPrivateHosts?: readonly string[];
  /** Cancels the download with the import's own deadline. */
  readonly signal?: AbortSignal;
  /** Lantern's version, for the user agent. */
  readonly version: string;
  /** What the fetch is for, in the user agent; recipe import unless told otherwise. */
  readonly purpose?: "recipe import" | "link preview";
  /** The page that named the image, sent as Referer: some sites refuse an image asked for without one. */
  readonly referer?: string;
  /** For tests: the deadline; 8 seconds. */
  readonly timeoutMs?: number;
  /** For tests: the size cap; 15 MB. */
  readonly maxBytes?: number;
}

/**
 * Downloads an image.
 *
 * @param url - The image's absolute http(s) address, as the page named it.
 * @param options - Lantern's version, and, for tests, the fetch and limits.
 * @returns The bytes, unchecked.
 * @throws ImageDownloadError with `invalid_link`, `private_address`, `timeout`, `unreachable`, `not_found`,
 *   `forbidden`, `rate_limited`, `server_error`, or `too_large`.
 */
export async function downloadImage(
  url: string,
  options: ImageDownloadOptions,
): Promise<Uint8Array> {
  let target: URL;
  try {
    target = new URL(url);
  } catch {
    throw new ImageDownloadError("invalid_link", "The image address isn't a URL.");
  }
  if (target.protocol !== "http:" && target.protocol !== "https:") {
    throw new ImageDownloadError("invalid_link", `Images over ${target.protocol} aren't fetched.`);
  }
  const maxBytes = options.maxBytes ?? 15 * 1024 * 1024;
  const doFetch =
    options.fetch ??
    createGuardedFetch({ allowHosts: options.allowPrivateHosts ?? allowedPrivateHosts() });
  const deadline = AbortSignal.timeout(options.timeoutMs ?? 8_000);
  const signal =
    options.signal === undefined ? deadline : AbortSignal.any([deadline, options.signal]);
  try {
    const response = await doFetch(target.href, {
      headers: {
        Accept: "image/avif,image/webp,image/png,image/jpeg,image/gif;q=0.9,*/*;q=0.1",
        "User-Agent": `Lantern/${options.version} (self-hosted family hub; ${options.purpose ?? "recipe import"})`,
        ...(options.referer === undefined ? {} : { Referer: options.referer }),
      },
      redirect: "follow",
      signal,
    });
    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined);
      throw new ImageDownloadError(
        codeForStatus(response.status),
        `The site answered ${String(response.status)}.`,
      );
    }
    if (Number(response.headers.get("content-length") ?? "0") > maxBytes) {
      await response.body?.cancel().catch(() => undefined);
      throw new ImageDownloadError("too_large", "The image is over the size limit.");
    }
    return await readCappedBytes(response, maxBytes);
  } catch (error) {
    if (error instanceof ImageDownloadError) throw error;
    if (error instanceof BodyTooLargeError) {
      throw new ImageDownloadError("too_large", "The image is over the size limit.");
    }
    throw new ImageDownloadError(
      classifyFetchError(error),
      error instanceof Error ? error.message : "The request failed.",
    );
  }
}
