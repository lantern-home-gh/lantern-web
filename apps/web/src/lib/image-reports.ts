// image-reports.ts: an error report for a household image that fails to load, which no uncaught error ever shows: an
// <img>'s failure stays on its element, and the server's refusal of it is a 401 or a 404, not a 500 (#2049).

// The browser doesn't say why an image failed, so the first few failures in a page load ask the same address again
// for one byte and report the server's answer as a word, once per word: a grid of sixty refused photos is one report.
// What the household's own Immich, or a linked household, is to blame for isn't reported, since a change to Lantern
// can't mend it.
"use client";

import { apiEndpoint, problemSchema } from "@app/shared";
import { reportError, reportsCollecting } from "./reports";

/** Why an image failed, by the server's answer to the same address. */
export type ImageFailure =
  "refused" | "forbidden" | "missing" | "server error" | "unreadable" | "other";

/** How many failures one page load asks about, so a screen of failing images doesn't send a request for each. */
const MAX_PROBES = 5;

/**
 * The codes that are no fault of Lantern's. Immich is down, refuses the key, or no longer has the photo, which leaves at
 * the next sync. Or a linked household is down (or its Immich is), refuses this one, no longer shares the photo, or
 * can't be asked until an admin links the two again. Not the two `bad_response`s: a picture Lantern couldn't read may be
 * one it should learn to.
 */
const HOUSEHOLDS_OWN: ReadonlySet<string> = new Set([
  "immich_unreachable",
  "immich_unauthorized",
  "immich_not_found",
  "link_unreachable",
  "link_refused",
  "link_not_found",
  "link_paused",
]);

/**
 * How long nothing is asked after an answer that's the household's own, in milliseconds. Such an answer doesn't count
 * toward `MAX_PROBES`: a wall display can stay open for weeks, and an evening without Immich would use them all up.
 */
const QUIET_MS = 60_000;

let quietUntil = 0;
let probes = 0;
let probing = false;
/** The reasons already reported in this page load. */
const reported = new Set<ImageFailure>();

/**
 * The reason for a failed image, from the server's answer to its address.
 *
 * @param status - The HTTP status.
 * @param code - The problem's code, if it has one.
 * @returns The reason: an answer that sends the file means the browser couldn't draw it. Null for a failure that's the
 *   household's own, which isn't reported.
 */
export function imageFailureOf(status: number, code?: string): ImageFailure | null {
  if (code !== undefined && HOUSEHOLDS_OWN.has(code)) return null;
  if (code === "immich_bad_response" || code === "link_bad_response") return "unreadable";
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
 * Nothing is reported offline, for an address that isn't Lantern's media, for a failure of the household's own Immich or
 * a linked household, or while the household sends no reports (the demo never does).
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
  if (performance.now() < quietUntil) return;
  if (typeof navigator !== "undefined" && "onLine" in navigator && !navigator.onLine) return;
  probing = true;
  probes += 1;
  let status: number;
  let code: string | undefined;
  try {
    // One byte is enough to learn the answer; no-store, so a copy the browser kept can't answer for the server.
    const response = await fetcher(src, {
      headers: { Range: "bytes=0-0" },
      credentials: apiEndpoint() === null ? "same-origin" : "omit",
      cache: "no-store",
    });
    status = response.status;
    if (response.ok) await response.body?.cancel();
    else code = await problemCode(response);
  } catch {
    // Unreachable: the offline badge says so already, and there's nothing of ours to report.
    return;
  } finally {
    probing = false;
  }
  const failure = imageFailureOf(status, code);
  if (failure === null) {
    probes -= 1;
    quietUntil = performance.now() + QUIET_MS;
    return;
  }
  if (reported.has(failure)) return;
  reported.add(failure);
  const error = new Error(`A household image failed to load: ${failure}`);
  error.name = "ImageLoadError";
  reportError(error);
}

/**
 * The code in a refusal's body.
 *
 * @param response - The refusal; its body is read.
 * @returns The code; undefined for a body that isn't Lantern's, such as a proxy's own 502.
 */
async function problemCode(response: Response): Promise<string | undefined> {
  const body: unknown = await response.json().catch(() => null);
  return problemSchema.safeParse(body).data?.code;
}

/** Forgets what this page load probed and reported, for tests. */
export function resetImageReports(): void {
  quietUntil = 0;
  probes = 0;
  probing = false;
  reported.clear();
}
