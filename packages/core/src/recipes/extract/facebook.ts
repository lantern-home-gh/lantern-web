// facebook.ts: a Facebook post read from its page: its caption from the page's description, made whole from the page's
// `application/json` scripts when the description is cut off, and its picture (docs/integrations/facebook.md).

// Facebook's description (og:description, or else the description meta) is the caption, cut off with "..." when it's
// long; the whole caption is then one of the `text` fields in the page's data. Where that field sits varies from a reel
// to a post, so the longest one that starts with the description is taken rather than a path. Only a page whose
// canonical link is on facebook.com is read this way, so another site's description is never taken for a caption.

import { jsonValues, parseJson } from "./json-data";
import { resolveHttp } from "./normalize";
import type { CaptionPost } from "./post";

/** What a Facebook page says about itself that its post is read from. */
export interface FacebookPage {
  /** The page's canonical link, resolved, or else its final address. */
  readonly canonicalUrl: string;
  /** og:description, as written. */
  readonly ogDescription: string | null;
  /** The description meta, as written. */
  readonly description: string | null;
  readonly ogImage: string | null;
  readonly twitterImage: string | null;
  /** The text of each of the page's `application/json` scripts. */
  readonly jsonData: readonly string[];
}

/** How Facebook marks a description it cut off. */
const CUT = /(?:\.\.\.|…)$/u;

/**
 * Text with its runs of whitespace made single spaces, as a description is compared with the data.
 *
 * @param text - The text.
 * @returns It, flattened.
 */
function flat(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

/**
 * Whether an address is on Facebook.
 *
 * @param url - The address.
 * @returns True for facebook.com and its subdomains.
 */
function onFacebook(url: string): boolean {
  try {
    return /(?:^|\.)facebook\.com$/u.test(new URL(url).hostname);
  } catch {
    return false;
  }
}

/**
 * The whole caption a cut-off description starts, from the page's data.
 *
 * Facebook keeps a post's words as `{ text, ranges }` objects, so only `text` fields are looked at: the page's title,
 * which can start with the caption too and run on with the page's name, is under another key.
 *
 * @param start - The description, flattened, without its "...".
 * @param minLength - The shortest a flattened text may be: past the description as written, so a copy of the cut
 *   description in the data isn't taken for the whole.
 * @param scripts - The page's JSON scripts.
 * @returns The longest text in them that starts with it, line breaks kept; or null when none does.
 */
function wholeCaption(start: string, minLength: number, scripts: readonly string[]): string | null {
  let best: string | null = null;
  for (const script of scripts) {
    for (const value of jsonValues(parseJson(script))) {
      if (value === null || typeof value !== "object" || !("text" in value)) continue;
      const { text } = value;
      if (typeof text !== "string" || text.length < minLength) continue;
      if (text.length <= (best?.length ?? 0)) continue;
      const words = flat(text);
      if (words.length >= minLength && words.startsWith(start)) best = text;
    }
  }
  return best;
}

/**
 * Reads a Facebook post from its page.
 *
 * @param page - The page's canonical link, descriptions, images, and JSON scripts.
 * @param pageUrl - The page's final address, the base for the images.
 * @returns The post with its caption, the canonical link as its address, and og:image then twitter:image; `complete`
 *   false when the description was cut off and the data didn't hold the rest. Null for a page that isn't on
 *   facebook.com or has no description.
 */
export function readFacebookPost(page: FacebookPage, pageUrl: string): CaptionPost | null {
  if (!onFacebook(page.canonicalUrl)) return null;
  const description = page.ogDescription ?? page.description;
  if (description === null) return null;
  const written = flat(description);
  const cut = CUT.test(written);
  // The description's own line breaks are kept: the caption rules read a line at a time.
  const shown = cut ? description.trimEnd().replace(CUT, "").trimEnd() : description;
  if (shown === "") return null;
  const whole = cut ? wholeCaption(flat(shown), written.length + 1, page.jsonData) : null;
  const images = [page.ogImage, page.twitterImage]
    .map((url) => resolveHttp(url, pageUrl))
    .filter((url): url is string => url !== null);
  return {
    caption: whole ?? shown,
    complete: !cut || whole !== null,
    title: null,
    shareTitle: null,
    postUrl: page.canonicalUrl,
    imageUrls: [...new Set(images)],
  };
}
