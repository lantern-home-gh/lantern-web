// instagram.ts: an Instagram post read from its page: its caption, code, author, and pictures, from the page's
// `application/json` scripts, where a signed-out reader's page keeps the post (docs/integrations/instagram.md).

// Instagram's data is its own and undocumented, so only the small shape used here is checked, leniently, wherever the
// key that holds it sits; a page in another shape, or a post Instagram keeps from signed-out readers, reads as no post.

import * as z from "zod";
import { jsonValues, parseJson } from "./json-data";
import { resolveHttp } from "./normalize";
import type { CaptionPost } from "./post";

/** The key Instagram's page data keeps the post under. */
const MEDIA_KEY = "xig_polaris_media";

/**
 * A field read leniently: a value of another type is as good as missing.
 *
 * @param schema - The field's schema.
 * @returns It, optional, and undefined for anything it refuses.
 */
const lenient = <T extends z.ZodType>(schema: T) => schema.optional().catch(undefined);

const mediaSchema = z.object({
  // Null for a post Instagram shows only to people signed in (an age-restricted one, say).
  if_not_gated_logged_out: z.object({
    // The post's short code, as in /p/<code>/.
    code: z.string().regex(/^[\w-]{5,40}$/),
    caption: lenient(z.object({ text: z.string() }).nullable()),
    // "clips" for a reel; "feed" or "carousel_container" for a photo post.
    product_type: lenient(z.string()),
    // The cover or first picture at its sizes, largest first.
    image_versions2: lenient(
      z.object({ candidates: z.array(z.object({ url: z.string() })).catch([]) }),
    ),
    display_uri: lenient(z.string()),
  }),
});

/**
 * Reads an Instagram post from its page's data.
 *
 * @param scripts - The text of each of the page's `application/json` scripts.
 * @param pageUrl - The page's final address, the base for the pictures.
 * @returns The post with its caption, its own address (`/reel/<code>/` or `/p/<code>/`), and as its images the
 *   largest picture, then the one the page shows; or null when no script holds a post in the shape read here.
 */
export function readInstagramPost(scripts: readonly string[], pageUrl: string): CaptionPost | null {
  for (const script of scripts) {
    // Most of the page's scripts are modules and settings; only parse the one that can hold the post.
    if (!script.includes(`"${MEDIA_KEY}"`)) continue;
    for (const value of jsonValues(parseJson(script))) {
      if (value === null || typeof value !== "object" || !(MEDIA_KEY in value)) continue;
      const parsed = mediaSchema.safeParse((value as Record<string, unknown>)[MEDIA_KEY]);
      if (!parsed.success) continue;
      const post = parsed.data.if_not_gated_logged_out;
      const images = [post.image_versions2?.candidates[0]?.url, post.display_uri]
        .map((url) => resolveHttp(url, pageUrl))
        .filter((url): url is string => url !== null);
      const kind = post.product_type === "clips" ? "reel" : "p";
      return {
        caption: post.caption?.text ?? "",
        complete: true,
        title: null,
        shareTitle: null,
        postUrl: `https://www.instagram.com/${kind}/${post.code}/`,
        imageUrls: [...new Set(images)],
      };
    }
  }
  return null;
}
