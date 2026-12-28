// fetch.ts: fetching a recipe page from a link a member pasted: through the SSRF guard, with an honest user agent, a
// 10-second deadline and an 8 MB cap, HTML only, decoded in the page's own charset (docs/integrations/recipe-sites.md).

import type { RecipeImportErrorCode } from "@app/shared";
import { classifyFetchError, codeForStatus } from "../net/fetch-errors";
import { allowedPrivateHosts, createGuardedFetch } from "../net/guarded-fetch";
import { BodyTooLargeError, decodeText, readCappedBytes } from "../net/read-body";

/** A recipe page that couldn't be fetched, with the import error code to answer. */
export class RecipeFetchError extends Error {
  /**
   * Creates the error.
   *
   * @param code - Why.
   * @param message - What happened, for the logs.
   */
  constructor(
    readonly code: RecipeImportErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "RecipeFetchError";
  }
}

export interface RecipeFetchOptions {
  /** For tests: the fetch to use; the guarded fetch by default. */
  readonly fetch?: typeof fetch;
  /** Hosts allowed to resolve to private addresses (APP_ALLOW_PRIVATE_FETCH). */
  readonly allowPrivateHosts?: readonly string[];
  /** Cancels the fetch with the import's own deadline. */
  readonly signal?: AbortSignal;
  /** The household's locale, sent as Accept-Language so a site answers in its language. */
  readonly locale: string;
  /** Lantern's version, for the user agent. */
  readonly version: string;
  /** What the fetch is for, in the user agent; recipe import unless told otherwise. */
  readonly purpose?: "recipe import" | "link preview";
  /** For tests: the deadline; 10 seconds. */
  readonly timeoutMs?: number;
  /** For tests: the size cap; 8 MB. */
  readonly maxBytes?: number;
}

/**
 * Whether a body with no Content-Type looks like a web page: a doctype or an `<html>` tag before anything else.
 *
 * @param bytes - The body's first bytes.
 * @returns True for HTML.
 */
function looksLikeHtml(bytes: Uint8Array): boolean {
  // A UTF-8 byte-order mark, then whitespace, may come before the doctype.
  const bom = bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf ? 3 : 0;
  const start = new TextDecoder("latin1").decode(bytes.subarray(bom, bom + 512)).trimStart();
  return /^<!doctype html|^<html[\s>]/i.test(start);
}

/** Facebook's mobile hosts, which send a reader without an account to sign in rather than to the post. */
const FACEBOOK_MOBILE = /^(?:m|mbasic|touch)\.facebook\.com$/iu;

/**
 * The address to fetch for a link: one on Facebook's mobile hosts is fetched from www.facebook.com, which shows a
 * signed-out reader the post (docs/integrations/facebook.md).
 *
 * @param target - The link as pasted.
 * @returns The address to fetch.
 */
function fetchableUrl(target: URL): URL {
  if (!FACEBOOK_MOBILE.test(target.hostname)) return target;
  const url = new URL(target.href);
  url.hostname = "www.facebook.com";
  return url;
}

/**
 * Fetches a recipe page.
 *
 * @param url - The link as pasted.
 * @param options - The household's locale, Lantern's version, and, for tests, the fetch and limits.
 * @returns The page's text, and the address it came from after any redirects.
 * @throws RecipeFetchError with `invalid_link`, `private_address`, `timeout`, `unreachable`, `not_found`,
 *   `forbidden`, `rate_limited`, `server_error`, `too_large`, or `not_html`.
 */
export async function fetchRecipePage(
  url: string,
  options: RecipeFetchOptions,
): Promise<{ readonly html: string; readonly finalUrl: string }> {
  let target: URL;
  try {
    target = new URL(url);
  } catch {
    throw new RecipeFetchError("invalid_link", "The link isn't a URL.");
  }
  if (target.protocol !== "http:" && target.protocol !== "https:") {
    throw new RecipeFetchError("invalid_link", `Links with ${target.protocol} can't be fetched.`);
  }
  const maxBytes = options.maxBytes ?? 8 * 1024 * 1024;
  const language = options.locale.split("-")[0] ?? "en";
  const doFetch =
    options.fetch ??
    createGuardedFetch({ allowHosts: options.allowPrivateHosts ?? allowedPrivateHosts() });
  const deadline = AbortSignal.timeout(options.timeoutMs ?? 10_000);
  const signal =
    options.signal === undefined ? deadline : AbortSignal.any([deadline, options.signal]);
  try {
    const response = await doFetch(fetchableUrl(target).href, {
      headers: {
        Accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.1",
        "Accept-Language": `${options.locale},${language};q=0.9,*;q=0.5`,
        // An honest name: some sites refuse it, and then the member adds the recipe by hand.
        "User-Agent": `Lantern/${options.version} (self-hosted family hub; ${options.purpose ?? "recipe import"})`,
      },
      redirect: "follow",
      signal,
    });
    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined);
      throw new RecipeFetchError(
        codeForStatus(response.status),
        `The site answered ${String(response.status)}.`,
      );
    }
    if (Number(response.headers.get("content-length") ?? "0") > maxBytes) {
      await response.body?.cancel().catch(() => undefined);
      throw new RecipeFetchError("too_large", "The page is over the size limit.");
    }
    const type = (response.headers.get("content-type") ?? "").toLowerCase();
    const declaredHtml = type.includes("text/html") || type.includes("application/xhtml+xml");
    if (type !== "" && !declaredHtml) {
      await response.body?.cancel().catch(() => undefined);
      throw new RecipeFetchError("not_html", `The link is ${type}, not a web page.`);
    }
    const bytes = await readCappedBytes(response, maxBytes);
    if (type === "" && !looksLikeHtml(bytes)) {
      throw new RecipeFetchError("not_html", "The link isn't a web page.");
    }
    return {
      html: decodeText(bytes, response.headers.get("content-type")),
      finalUrl: response.url === "" ? target.href : response.url,
    };
  } catch (error) {
    if (error instanceof RecipeFetchError) throw error;
    if (error instanceof BodyTooLargeError) {
      throw new RecipeFetchError("too_large", "The page is over the size limit.");
    }
    throw new RecipeFetchError(
      classifyFetchError(error),
      error instanceof Error ? error.message : "The request failed.",
    );
  }
}
