// youtube.ts: a YouTube video read from its page, a Short or any other: its title, whole description, covers, and
// address, from the inline `ytInitialPlayerResponse` script the page keeps them in (docs/integrations/youtube.md).

// YouTube's oEmbed answer has no description and its Data API needs a key, so the page's own data is read, checked
// against the small shape used here; a page in another shape (YouTube's bot check, say) reads as no post, and the
// import falls back to the page's headings.

import * as z from "zod";
import { captionTitle } from "./caption";
import { resolveHttp } from "./normalize";
import type { CaptionPost } from "./post";

/** How the script holding a YouTube page's player data starts. */
export const YOUTUBE_DATA_START = /^\s*(?:var\s+)?ytInitialPlayerResponse\s*=\s*\{/u;

/**
 * A field read leniently: a value of another type is as good as missing.
 *
 * @param schema - The field's schema.
 * @returns It, optional, and undefined for anything it refuses.
 */
const lenient = <T extends z.ZodType>(schema: T) => schema.optional().catch(undefined);

/** A list of one picture at its sizes. */
const thumbnailsSchema = lenient(
  z.object({
    thumbnails: z
      .array(z.object({ url: z.string(), width: z.number().catch(0), height: z.number().catch(0) }))
      .catch([]),
  }),
);

const playerSchema = z.object({
  videoDetails: z.object({
    videoId: z.string().regex(/^[\w-]{11}$/),
    title: lenient(z.string()),
    // The whole description, its line breaks kept, for a Short and any other video alike.
    shortDescription: z.string().catch(""),
    // Frames at YouTube's fixed landscape sizes: a Short's are pillarboxed with a blurred copy of itself.
    thumbnail: thumbnailsSchema,
  }),
  microformat: lenient(
    z.object({
      // The cover in the video's own shape, portrait for a Short.
      playerMicroformatRenderer: z.object({ thumbnail: thumbnailsSchema }),
    }),
  ),
});

/**
 * The JSON object a player data script assigns, found by matching its braces outside strings: the script may go on
 * with other statements after it.
 *
 * @param script - The script's text.
 * @returns The object's text, or null when the script doesn't start with the assignment or never closes it.
 */
function assignedObject(script: string): string | null {
  const start = YOUTUBE_DATA_START.exec(script);
  if (start === null) return null;
  const open = start.index + start[0].length - 1;
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let index = open; index < script.length; index += 1) {
    const char = script[index];
    if (inString) {
      if (escaped) escaped = false;
      else if (char === "\\") escaped = true;
      else if (char === '"') inString = false;
    } else if (char === '"') inString = true;
    else if (char === "{") depth += 1;
    else if (char === "}") {
      depth -= 1;
      if (depth === 0) return script.slice(open, index + 1);
    }
  }
  return null;
}

/**
 * Whether an address is on YouTube.
 *
 * @param url - The address.
 * @returns True for youtube.com and its subdomains.
 */
function onYouTube(url: string): boolean {
  try {
    return /(?:^|\.)youtube\.com$/u.test(new URL(url).hostname);
  } catch {
    return false;
  }
}

/**
 * A picture's sizes as addresses, largest first.
 *
 * @param list - The picture's sizes.
 * @returns Their addresses.
 */
function largestFirst(list: z.infer<typeof thumbnailsSchema>): string[] {
  return [...(list?.thumbnails ?? [])]
    .sort((a, b) => b.width * b.height - a.width * a.height)
    .map((thumbnail) => thumbnail.url);
}

/**
 * Reads a YouTube video from its page's player data.
 *
 * @param script - The `ytInitialPlayerResponse` script's text.
 * @param canonicalUrl - The page's canonical link, resolved, or else its final address: a Short's is `/shorts/<id>`.
 * @param ogImage - The page's og:image, the cover the page shares.
 * @param pageUrl - The page's final address, the base for the pictures.
 * @returns The video with its title (emoji and hashtags dropped), its description as the caption, its address
 *   (`/shorts/<id>` for a Short, else `/watch?v=<id>`), and as its images the cover in its own shape largest first,
 *   og:image, then the landscape frames largest first; or null for a page that isn't on youtube.com or whose data isn't
 *   a video in the shape read here.
 */
export function readYouTubePost(
  script: string,
  canonicalUrl: string,
  ogImage: string | null,
  pageUrl: string,
): CaptionPost | null {
  if (!onYouTube(canonicalUrl)) return null;
  const text = assignedObject(script);
  if (text === null) return null;
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }
  const parsed = playerSchema.safeParse(value);
  if (!parsed.success) return null;
  const video = parsed.data.videoDetails;
  const short = new URL(canonicalUrl).pathname === `/shorts/${video.videoId}`;
  const images = [
    ...largestFirst(parsed.data.microformat?.playerMicroformatRenderer.thumbnail),
    ogImage,
    ...largestFirst(video.thumbnail),
  ]
    .map((url) => resolveHttp(url, pageUrl))
    .filter((url): url is string => url !== null);
  return {
    caption: video.shortDescription,
    complete: true,
    title: video.title === undefined ? null : captionTitle(video.title),
    shareTitle: null,
    postUrl: short
      ? `https://www.youtube.com/shorts/${video.videoId}`
      : `https://www.youtube.com/watch?v=${video.videoId}`,
    imageUrls: [...new Set(images)],
  };
}
