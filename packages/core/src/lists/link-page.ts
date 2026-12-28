// link-page.ts: what a page says of itself for a link's preview: its title, a line about it, its site's name, and its
// pictures.

// Most sites describe a page for sharing in Open Graph tags, which is what a phone's messaging app reads. Shops that
// don't still name the product in the page's title and picture it in schema.org data, or on Amazon in the page itself.
// The page is parsed by the recipe import's own reader (recipes/extract/page.ts).

import { sourceHostOf } from "@app/shared";
import { attrOf, elementsOf, loadParse5, type HtmlDocument } from "../recipes/extract/html";
import { jsonValues, parseJson } from "../recipes/extract/json-data";
import { resolveHttp } from "../recipes/extract/normalize";
import { readPage } from "../recipes/extract/page";

/** The longest title, line, and site name kept; the columns' sizes. */
const LIMITS = { title: 300, description: 500, siteName: 100 } as const;

/** What a page says of itself. */
export interface LinkPage {
  readonly title: string | null;
  readonly description: string | null;
  readonly siteName: string | null;
  /** Absolute addresses of its pictures, best first. */
  readonly imageUrls: readonly string[];
}

/**
 * Text as one line within a limit, or null when nothing is left.
 *
 * @param text - The text.
 * @param limit - The most characters.
 * @returns It, trimmed, its last character an ellipsis when cut.
 */
function line(text: string | null, limit: number): string | null {
  const value = text?.replace(/\s+/gu, " ").trim() ?? "";
  if (value === "") return null;
  if (value.length <= limit) return value;
  // Without the first half of an emoji the cut went through.
  const cut = value.slice(0, limit - 1).replace(/[\uD800-\uDBFF]$/u, "");
  return `${cut.trimEnd()}…`;
}

/**
 * A name down to its letters and digits, so "West Elm" and "westelm" are one.
 *
 * @param name - The name.
 * @returns It, squashed.
 */
function squash(name: string): string {
  return name.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
}

/**
 * A title without its site's name at either end ("Arc lamp | West Elm", "Amazon.com: Arc lamp"), which the preview
 * shows by itself.
 *
 * @param title - The title.
 * @param names - What the site is called: its own name, and its host with and without its ending.
 * @returns The title; unchanged when the name is all there is, or isn't there.
 */
function withoutSite(title: string, names: readonly string[]): string {
  const known = new Set(names.map(squash));
  const after = /^(.*\S)\s+[|\-–—·:]\s+(\S.*)$/u.exec(title);
  if (after?.[1] !== undefined && known.has(squash(after[2] ?? ""))) return after[1];
  const before = /^([^:|]*[^\s:|])\s*[:|]\s+(\S.*)$/u.exec(title);
  if (before?.[2] !== undefined && known.has(squash(before[1] ?? ""))) return before[2];
  return title;
}

/**
 * The pictures a page's schema.org Product gives.
 *
 * @param blocks - The text of its JSON-LD scripts.
 * @returns Their addresses, as written.
 */
function productImages(blocks: readonly string[]): unknown[] {
  for (const block of blocks) {
    for (const value of jsonValues(parseJson(block))) {
      if (value === null || typeof value !== "object" || !("image" in value)) continue;
      const types: unknown[] = "@type" in value ? [value["@type"]].flat() : [];
      if (!types.some((type) => typeof type === "string" && /^Product(?:Group)?$/u.test(type))) {
        continue;
      }
      // One picture, a list of them, or an ImageObject for each.
      return [value.image]
        .flat()
        .map((image: unknown) =>
          image !== null && typeof image === "object"
            ? ((image as { url?: unknown; contentUrl?: unknown }).url ??
              (image as { contentUrl?: unknown }).contentUrl)
            : image,
        );
    }
  }
  return [];
}

/**
 * An Amazon product page's picture: it has no sharing tags, and marks its main one by this id, the full size beside the
 * one shown.
 *
 * @param document - The parsed page.
 * @returns Its address, or null on any other page.
 */
function landingImage(document: HtmlDocument): string | null {
  for (const element of elementsOf(document)) {
    if (element.tagName === "img" && attrOf(element, "id") === "landingImage") {
      const full = attrOf(element, "data-old-hires");
      return full === null || full === "" ? attrOf(element, "src") : full;
    }
  }
  return null;
}

/**
 * Reads a page for its preview.
 *
 * @param html - The page, decoded.
 * @param pageUrl - Its final address, after redirects.
 * @returns What it says of itself; a field it doesn't give is null, and a page that says nothing has no pictures
 *   either.
 */
export async function readLinkPage(html: string, pageUrl: string): Promise<LinkPage> {
  const page = readPage(await loadParse5(), html);
  const base = resolveHttp(page.baseHref, pageUrl) ?? pageUrl;
  const host = sourceHostOf(pageUrl) ?? "";
  const siteName = line(page.ogSiteName, LIMITS.siteName);
  const shared = page.ogTitle ?? page.twitterTitle;
  const title = line(shared ?? page.title, LIMITS.title);
  const images = [
    page.ogImage,
    page.twitterImage,
    ...productImages(page.jsonLd),
    landingImage(page.document),
  ].flatMap((image) => resolveHttp(image, base) ?? []);
  return {
    title:
      title === null
        ? null
        : withoutSite(title, [siteName ?? host, host, host.split(".").at(-2) ?? host]),
    // A page that has no title for sharing says little in its description either: Amazon's names a whole department.
    description: line(
      page.ogDescription ?? (shared === null ? null : page.description),
      LIMITS.description,
    ),
    siteName,
    imageUrls: [...new Set(images)],
  };
}
