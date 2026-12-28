// image-reports.ts: an error report for a household image that fails to load, which no uncaught error ever shows: an
// <img>'s failure stays on its element, and the server's refusal of it is a 401 or a 404, not a 500 (#2049).

// The browser doesn't say why an image failed, so the first few failures in a page load ask the same address again
// for one byte and report the server's answer as a word, once per word: a grid of sixty refused photos is one report.
"use client";

import { apiEndpoint } from "@app/shared";
import { reportError, reportsCollecting } from "./reports";

/** Why an image failed, by the server's answer to the same address. */
export type ImageFailure =
  "refused" | "forbidden" | "missing" | "server error" | "unreadable" | "other";

/** How many failures one page load asks about, so a screen of failing images doesn't send a request for each. */
const MAX_PROBES = 5;

let probes = 0;
let probing = false;
/** The reasons already reported in this page load. */
const reported = new Set<ImageFailure>();

/**
 * The reason for a failed image, from the status the server answers its address with.
 *
 * @param status - The HTTP status.
 * @returns The reason: an answer that sends the file means the browser couldn't draw it.
 */
export function imageFailureOf(status: number): ImageFailure {
  if (status === 401) return "refused";
  if (status === 403) return "forbidden";
  if (status === 404 || status === 410) return "missing";
  if (status >= 500) return "server error";
  if (status >= 200 && status < 300) return "unreadable";
  return "other";
}

/**
 * Whether an address is one of Lantern's media files, the only images this reports: a blob's is the page's own.
 *
 * @param src - The address the image loaded from, relative on the web or the server's in the phone app.
 * @returns True for `/api/v1/media/…`.
 */
export function isMediaAddress(src: string): boolean {
  try {
    return new URL(src, "https://lantern.invalid").pathname.startsWith("/api/v1/media/");
  } catch {
    return false;
  }
}

/**
 * Reports a household image that failed to load, with the reason the server gives, once per reason a page load.
 * Nothing is reported offline, for an address that isn't Lantern's media, or while the household sends no reports
 * (the demo never does).
 *
 * @param src - The address that failed, as the `<img>` had it (in the phone app, with its media ticket).
 * @param fetcher - The fetch to ask with; tests pass a fake.
 * @returns Resolves once reported or passed over; never rejects.
 * Side effects: at most `MAX_PROBES` one-byte requests a page load; `reportError`.
 */
export async function reportImageFailure(
  src: string,
  fetcher: (input: string, init: RequestInit) => Promise<Response> = fetch,
): Promise<void> {
  if (!reportsCollecting() || !isMediaAddress(src) || probing || probes >= MAX_PROBES) return;
  if (typeof navigator !== "undefined" && "onLine" in navigator && !navigator.onLine) return;
  probing = true;
  probes += 1;
  let status: number;
  try {
    // One byte is enough to learn the answer; no-store, so a copy the browser kept can't answer for the server.
    const response = await fetcher(src, {
      headers: { Range: "bytes=0-0" },
      credentials: apiEndpoint() === null ? "same-origin" : "omit",
      cache: "no-store",
    });
    status = response.status;
    await response.body?.cancel();
  } catch {
    // Unreachable: the offline badge says so already, and there's nothing of ours to report.
    return;
  } finally {
    probing = false;
  }
  const failure = imageFailureOf(status);
  if (reported.has(failure)) return;
  reported.add(failure);
  const error = new Error(`A household image failed to load: ${failure}`);
  error.name = "ImageLoadError";
  reportError(error);
}

/** Forgets what this page load probed and reported, for tests. */
export function resetImageReports(): void {
  probes = 0;
  probing = false;
  reported.clear();
}
