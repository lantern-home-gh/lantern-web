// tiktok.ts: a TikTok post read from its page: its caption, cover, and address, from the page's
// `__UNIVERSAL_DATA_FOR_REHYDRATION__` JSON, the only place the page keeps them (docs/integrations/tiktok.md).

// TikTok's documented oEmbed answer no longer carries the caption, so the page's own data is read, checked against the
// small shape used here; a page in another shape reads as no post, and the import falls back to the page's headings.

import * as z from "zod";
import { resolveHttp } from "./normalize";
import type { CaptionPost } from "./post";

/** The `id` of the script holding a TikTok page's data. */
export const TIKTOK_DATA_ID = "__UNIVERSAL_DATA_FOR_REHYDRATION__";

/**
 * A field read leniently: a value of another type is as good as missing.
 *
 * @param schema - The field's schema.
 * @returns It, optional, and undefined for anything it refuses.
 */
const lenient = <T extends z.ZodType>(schema: T) => schema.optional().catch(undefined);

const itemSchema = z.object({
  id: z.string().regex(/^\d{1,30}$/),
  desc: z.string().catch(""),
  // The caption's lines, one entry each; `desc` joins them with spaces.
  contents: z.array(z.object({ desc: z.string().catch("") })).catch([]),
  author: lenient(z.object({ uniqueId: z.string().regex(/^[\w.]{1,64}$/) })),
  video: lenient(z.object({ cover: lenient(z.string()), originCover: lenient(z.string()) })),
  // A photo post's pictures, in order.
  imagePost: lenient(
    z.object({
      images: z.array(z.object({ imageURL: z.object({ urlList: z.array(z.string()) }) })).catch([]),
    }),
  ),
});

const dataSchema = z.object({
  __DEFAULT_SCOPE__: z.object({
    "webapp.video-detail": z.object({
      itemInfo: z.object({ itemStruct: itemSchema }),
      shareMeta: lenient(z.object({ title: lenient(z.string()) })),
    }),
  }),
});

/**
 * Reads a TikTok post from its page's data.
 *
 * @param json - The `__UNIVERSAL_DATA_FOR_REHYDRATION__` script's text.
 * @param pageUrl - The page's final address, the base for the images.
 * @returns The post, its share title "Name on TikTok", and as its images the original cover, the cover, then a photo
 *   post's first picture; or null when the data isn't a post in the shape read here.
 */
export function readTikTokPost(json: string, pageUrl: string): CaptionPost | null {
  let value: unknown;
  try {
    value = JSON.parse(json);
  } catch {
    return null;
  }
  const parsed = dataSchema.safeParse(value);
  if (!parsed.success) return null;
  const detail = parsed.data.__DEFAULT_SCOPE__["webapp.video-detail"];
  const item = detail.itemInfo.itemStruct;
  const kind = item.imagePost === undefined ? "video" : "photo";
  // The original cover first: `cover` may be a copy with TikTok's logo over it.
  const images = [
    item.video?.originCover,
    item.video?.cover,
    item.imagePost?.images[0]?.imageURL.urlList[0],
  ]
    .map((url) => resolveHttp(url, pageUrl))
    .filter((url): url is string => url !== null);
  return {
    caption:
      item.contents.length > 0 ? item.contents.map((line) => line.desc).join("\n") : item.desc,
    complete: true,
    title: null,
    shareTitle: detail.shareMeta?.title ?? null,
    postUrl:
      item.author === undefined
        ? null
        : `https://www.tiktok.com/@${item.author.uniqueId}/${kind}/${item.id}`,
    imageUrls: [...new Set(images)],
  };
}
