// page.ts: what a recipe page says about itself outside its recipe: its JSON-LD blocks, JSON data, and a YouTube page's
// player data, title, base address, canonical link, descriptions, and card titles and images, in one pass over it.

import { attrOf, elementsOf, isHtml, textOf, type HtmlDocument, type Parse5 } from "./html";
import { TIKTOK_DATA_ID } from "./tiktok";
import { YOUTUBE_DATA_START } from "./youtube";

/** A page, parsed, with what extraction reads from its head. */
export interface PageFacts {
  /** The parsed document, for microdata. */
  readonly document: HtmlDocument;
  /** The text of each `application/ld+json` script, in document order. */
  readonly jsonLd: readonly string[];
  /** A TikTok page's data script, whose post holds the caption (tiktok.ts). */
  readonly tiktokData: string | null;
  /** A YouTube page's `ytInitialPlayerResponse` script, whose video holds the description (youtube.ts). */
  readonly youtubeData: string | null;
  /** The text of each `application/json` script, in document order: where Instagram and Facebook keep a post. */
  readonly jsonData: readonly string[];
  /** og:description, as written, line breaks kept: a Facebook post's caption, perhaps cut off (facebook.ts). */
  readonly ogDescription: string | null;
  /** The description meta, as written. */
  readonly description: string | null;
  /** The first `<title>`'s text, whitespace collapsed. */
  readonly title: string | null;
  /** The first `<base href>`, as written. */
  readonly baseHref: string | null;
  /** The first `<link rel="canonical">`'s href, as written. */
  readonly canonicalHref: string | null;
  readonly ogTitle: string | null;
  /** og:site_name: what the site calls itself, for a link preview (LST-13). */
  readonly ogSiteName: string | null;
  /** og:image, og:image:url, or og:image:secure_url, whichever comes first. */
  readonly ogImage: string | null;
  readonly twitterTitle: string | null;
  /** twitter:image or twitter:image:src. */
  readonly twitterImage: string | null;
}

/** The meta names and properties read, and the fact each fills. */
const META: Readonly<
  Record<string, "ogTitle" | "ogSiteName" | "ogImage" | "twitterTitle" | "twitterImage">
> = {
  "og:title": "ogTitle",
  "og:site_name": "ogSiteName",
  "og:image": "ogImage",
  "og:image:url": "ogImage",
  "og:image:secure_url": "ogImage",
  "twitter:title": "twitterTitle",
  "twitter:image": "twitterImage",
  "twitter:image:src": "twitterImage",
};

/**
 * Whether a script's type is JSON-LD, ignoring case and parameters.
 *
 * @param type - The `type` attribute.
 * @returns True for `application/ld+json`.
 */
function isJsonLd(type: string | null): boolean {
  return type?.split(";")[0]?.trim().toLowerCase() === "application/ld+json";
}

/**
 * Whether a script's type is JSON data, ignoring case and parameters.
 *
 * @param type - The `type` attribute.
 * @returns True for `application/json`.
 */
function isJsonData(type: string | null): boolean {
  return type?.split(";")[0]?.trim().toLowerCase() === "application/json";
}

/**
 * Text trimmed, or null when nothing is left.
 *
 * @param text - The text.
 * @returns It, its line breaks kept.
 */
function trimmed(text: string | null): string | null {
  const value = text?.trim() ?? "";
  return value === "" ? null : value;
}

/**
 * Text with its runs of whitespace made single spaces, or null when nothing is left.
 *
 * @param text - The text.
 * @returns It, collapsed.
 */
function collapsed(text: string | null): string | null {
  const value = text?.replace(/\s+/g, " ").trim() ?? "";
  return value === "" ? null : value;
}

/**
 * Parses a page and reads its head.
 *
 * @param parse5 - The loaded parser.
 * @param html - The page.
 * @returns The facts; the first of each wins, as browsers and crawlers read them.
 */
export function readPage(parse5: Parse5, html: string): PageFacts {
  const document = parse5.parse(html);
  const jsonLd: string[] = [];
  const jsonData: string[] = [];
  const facts: {
    tiktokData: string | null;
    youtubeData: string | null;
    ogDescription: string | null;
    description: string | null;
    title: string | null;
    baseHref: string | null;
    canonicalHref: string | null;
    ogTitle: string | null;
    ogSiteName: string | null;
    ogImage: string | null;
    twitterTitle: string | null;
    twitterImage: string | null;
  } = {
    tiktokData: null,
    youtubeData: null,
    ogDescription: null,
    description: null,
    title: null,
    baseHref: null,
    canonicalHref: null,
    ogTitle: null,
    ogSiteName: null,
    ogImage: null,
    twitterTitle: null,
    twitterImage: null,
  };
  for (const element of elementsOf(document)) {
    if (!isHtml(element)) continue;
    switch (element.tagName) {
      case "script":
        if (isJsonLd(attrOf(element, "type"))) jsonLd.push(textOf(element));
        else if (attrOf(element, "id") === TIKTOK_DATA_ID) facts.tiktokData ??= textOf(element);
        else if (isJsonData(attrOf(element, "type"))) jsonData.push(textOf(element));
        else if (facts.youtubeData === null) {
          const text = textOf(element);
          if (YOUTUBE_DATA_START.test(text)) facts.youtubeData = text;
        }
        break;
      case "title":
        facts.title ??= collapsed(textOf(element));
        break;
      case "base":
        facts.baseHref ??= collapsed(attrOf(element, "href"));
        break;
      case "link": {
        const rel = (attrOf(element, "rel") ?? "").toLowerCase().split(/\s+/);
        if (rel.includes("canonical")) facts.canonicalHref ??= collapsed(attrOf(element, "href"));
        break;
      }
      case "meta": {
        const key = (attrOf(element, "property") ?? attrOf(element, "name") ?? "").toLowerCase();
        const fact = META[key];
        const content = attrOf(element, "content");
        if (fact !== undefined) facts[fact] ??= collapsed(content);
        else if (key === "og:description") facts.ogDescription ??= trimmed(content);
        else if (key === "description") facts.description ??= trimmed(content);
        break;
      }
      default:
        break;
    }
  }
  return { document, jsonLd, jsonData, ...facts };
}
