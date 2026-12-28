// fetch.ts: fetching a subscribed calendar's link, with the limits and the plain-language failures a household can act
// on.

// Apple's iCloud public links are the first provider (docs/integrations/icloud.md); any ICS or webcal link goes the
// same way. The fetch is injectable, so no test reaches the network.

import type { FeedErrorCode } from "@app/shared";
import { sha256Hex } from "../crypto";
import { classifyFetchError, codeForStatus } from "../net/fetch-errors";
import { allowedPrivateHosts, createGuardedFetch } from "../net/guarded-fetch";
import { BodyTooLargeError, readCappedBytes } from "../net/read-body";

/** A failure with a code Settings can explain. */
export class FeedError extends Error {
  /**
   * Creates the failure.
   *
   * @param code - What went wrong, from FEED_ERROR_CODES.
   * @param message - The detail, for the log.
   */
  constructor(
    readonly code: FeedErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "FeedError";
  }
}

export interface FeedFetchOptions {
  /**
   * The fetch to use; tests pass a fake. By default, the guarded fetch: a calendar link is a user-submitted URL, so
   * it may not reach the server's own network (SPEC Section 9).
   */
  readonly fetch?: typeof fetch;
  /** LAN hosts the guarded fetch may reach anyway; APP_ALLOW_PRIVATE_FETCH by default. */
  readonly allowPrivateHosts?: readonly string[];
  /** How long one request may take; 20 s by default. */
  readonly timeoutMs?: number;
  /** The largest body accepted; 10 MB by default, far above any family calendar. */
  readonly maxBytes?: number;
}

/** What the last successful fetch left behind, so the next one can be conditional. */
export interface PreviousFetch {
  readonly resolvedUrl: string | null;
  readonly etag: string | null;
  readonly lastModified: string | null;
  readonly bodyHash: string | null;
}

export const NO_PREVIOUS_FETCH: PreviousFetch = {
  resolvedUrl: null,
  etag: null,
  lastModified: null,
  bodyHash: null,
};

/** The outcome: unchanged, or a new body to import. Either way, the address that answered and its validators. */
export type FeedFetchResult =
  | {
      readonly changed: false;
      readonly url: string;
      readonly etag: string | null;
      readonly lastModified: string | null;
    }
  | {
      readonly changed: true;
      readonly url: string;
      readonly etag: string | null;
      readonly lastModified: string | null;
      readonly body: string;
      readonly bodyHash: string;
    };

const ICLOUD_CALDAV = /^p(\d+)-caldav\.icloud\.com$/i;

/**
 * The addresses to try for a pasted link, best first.
 *
 * `webcal:` (and `webcals:`) only tell a calendar app to subscribe; the calendar itself is served over HTTPS. An
 * iCloud public link names a `pNN-caldav.icloud.com` host, and fetching it with only the scheme changed has been
 * reported to answer 404, while the same path on `pNN-calendars.icloud.com` answers with the calendar (the host
 * Apple's own public calendars use); so that comes first, and the link as given is the fallback in case Apple
 * changes it back (docs/integrations/icloud.md).
 *
 * @param link - What the admin pasted.
 * @returns One or two absolute http(s) URLs.
 * @throws FeedError (`invalid_link`) for anything that isn't an http, https, or webcal address.
 */
export function feedUrlCandidates(link: string): string[] {
  let url: URL;
  try {
    url = new URL(link.trim());
  } catch {
    throw new FeedError("invalid_link", "Not a URL.");
  }
  const scheme = url.protocol.toLowerCase();
  if (scheme === "webcal:" || scheme === "webcals:") {
    url = new URL(`https:${url.href.slice(url.protocol.length)}`);
  } else if (scheme !== "https:" && scheme !== "http:") {
    throw new FeedError("invalid_link", `The scheme ${scheme} isn't a calendar link.`);
  }
  if (url.hostname === "") throw new FeedError("invalid_link", "The link has no host.");
  const icloud = ICLOUD_CALDAV.exec(url.hostname);
  if (icloud !== null) {
    const calendars = new URL(url.href);
    calendars.protocol = "https:";
    calendars.hostname = `p${icloud[1] ?? ""}-calendars.icloud.com`;
    return [calendars.href, url.href];
  }
  return [url.href];
}

/**
 * Fetches a calendar link, conditionally when there was a previous fetch from the same address.
 *
 * Network calls: one GET per candidate address until one answers (a 404 moves on to the next); redirects are
 * followed. An answer of 304, or a body whose hash matches the last one imported, is "unchanged".
 *
 * @param link - The link as the admin pasted it.
 * @param previous - The last fetch's address, validators, and body hash.
 * @param options - The fetch, the timeout, and the size limit.
 * @returns Unchanged, or the new body with its hash.
 * @throws FeedError with the code Settings shows.
 */
export async function fetchFeed(
  link: string,
  previous: PreviousFetch,
  options: FeedFetchOptions = {},
): Promise<FeedFetchResult> {
  const candidates = feedUrlCandidates(link);
  // The address that worked last time goes first; the others stay as fallbacks.
  const ordered =
    previous.resolvedUrl !== null && candidates.includes(previous.resolvedUrl)
      ? [previous.resolvedUrl, ...candidates.filter((url) => url !== previous.resolvedUrl)]
      : candidates;
  let notFound: FeedError | undefined;
  for (const url of ordered) {
    try {
      return await fetchOne(
        url,
        url === previous.resolvedUrl ? previous : NO_PREVIOUS_FETCH,
        previous.bodyHash,
        options,
      );
    } catch (error) {
      if (error instanceof FeedError && error.code === "not_found") {
        notFound = error;
        continue;
      }
      throw error;
    }
  }
  throw notFound ?? new FeedError("not_found", "No address answered.");
}

/**
 * One GET.
 *
 * @param url - The address.
 * @param validators - The ETag and Last-Modified to send, when they came from this address.
 * @param lastHash - The hash of the last body imported, from any address.
 * @param options - The fetch, the timeout, and the size limit.
 * @returns The outcome.
 * @throws FeedError.
 */
async function fetchOne(
  url: string,
  validators: PreviousFetch,
  lastHash: string | null,
  options: FeedFetchOptions,
): Promise<FeedFetchResult> {
  const maxBytes = options.maxBytes ?? 10 * 1024 * 1024;
  const headers: Record<string, string> = {
    Accept: "text/calendar, text/plain;q=0.8, */*;q=0.5",
    "User-Agent": "Lantern (self-hosted family calendar; calendar subscription)",
  };
  if (validators.etag !== null) headers["If-None-Match"] = validators.etag;
  if (validators.lastModified !== null) headers["If-Modified-Since"] = validators.lastModified;
  let response: Response;
  const doFetch =
    options.fetch ??
    createGuardedFetch({ allowHosts: options.allowPrivateHosts ?? allowedPrivateHosts() });
  try {
    response = await doFetch(url, {
      headers,
      redirect: "follow",
      signal: AbortSignal.timeout(options.timeoutMs ?? 20_000),
    });
  } catch (error) {
    const failure = classifyFetchError(error);
    if (failure === "timeout") {
      throw new FeedError("timeout", "The calendar's server didn't answer in time.");
    }
    throw new FeedError(failure, error instanceof Error ? error.message : "The request failed.");
  }
  const etag = response.headers.get("etag");
  const lastModified = response.headers.get("last-modified");
  if (response.status === 304) {
    // A 304 seldom repeats Last-Modified; dropping the stored one would make the next sync unconditional (#1369).
    return {
      changed: false,
      url,
      etag: etag ?? validators.etag,
      lastModified: lastModified ?? validators.lastModified,
    };
  }
  if (!response.ok) {
    await response.body?.cancel().catch(() => undefined);
    throw new FeedError(
      codeForStatus(response.status),
      `The server answered ${String(response.status)}.`,
    );
  }
  const length = Number(response.headers.get("content-length") ?? "0");
  if (length > maxBytes) {
    await response.body?.cancel().catch(() => undefined);
    throw new FeedError("too_large", `The calendar is ${String(length)} bytes.`);
  }
  const body = await readCapped(response, maxBytes);
  if (!body.includes("BEGIN:VCALENDAR")) {
    throw new FeedError("not_calendar", "The answer isn't an iCalendar file.");
  }
  const bodyHash = sha256Hex(body);
  if (bodyHash === lastHash) return { changed: false, url, etag, lastModified };
  return { changed: true, url, etag, lastModified, body, bodyHash };
}

/**
 * Reads a body as UTF-8, stopping at the limit.
 *
 * @param response - The response.
 * @param maxBytes - The limit.
 * @returns The text.
 * @throws FeedError (`too_large`) past the limit.
 */
async function readCapped(response: Response, maxBytes: number): Promise<string> {
  try {
    return new TextDecoder("utf-8").decode(await readCappedBytes(response, maxBytes));
  } catch (error) {
    if (error instanceof BodyTooLargeError) {
      throw new FeedError("too_large", `The calendar is over ${String(maxBytes)} bytes.`);
    }
    throw error;
  }
}
