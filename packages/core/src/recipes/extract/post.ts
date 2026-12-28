// post.ts: a recipe draft from a social post's caption, whichever site the post is on: TikTok (tiktok.ts), Instagram
// (instagram.ts), Facebook (facebook.ts), or YouTube (youtube.ts), each reading its post from the page's own data.

// The caption is read by caption.ts's rules; this decides whether what they found is a recipe or only prefills manual
// entry (docs/decisions/1005-tiktok-captions.md, 2009-instagram-facebook.md, 2015-youtube.md).

import { captionRecipe } from "./caption";
import type { RecipeExtraction } from "./extract";

/** A recipe needs at least this many ingredients, or the caption only prefills manual entry. */
const MIN_INGREDIENTS = 2;

/** A post, as its page describes it. */
export interface CaptionPost {
  /** The caption, a line per line. */
  readonly caption: string;
  /**
   * False when only the start of the caption was found (Facebook's description, cut off), which never makes a recipe:
   * its last ingredients and its steps may be missing.
   */
  readonly complete: boolean;
  /**
   * The post's own title, on a site that gives posts one (a YouTube video's), without its emoji and hashtags: the
   * recipe's title ahead of the caption's first line, which there is often a call to subscribe.
   */
  readonly title: string | null;
  /** The site's own title for the share card, such as "Name on TikTok". */
  readonly shareTitle: string | null;
  /** The post's own address, without a share link's tracking, when it's known. */
  readonly postUrl: string | null;
  /** The post's cover or first picture, best first: the recipe's photo candidates. */
  readonly imageUrls: readonly string[];
}

/**
 * A recipe draft from a post's caption.
 *
 * @param post - The post.
 * @param pageUrl - The page's final address: the recipe's source when the post's own address isn't known.
 * @param pageTitle - The page's title, the last fallback for the recipe's.
 * @returns A recipe titled by the post's own title, else the caption's, with the cover as its photo when the whole
 *   caption has at least two ingredients; otherwise what manual entry starts from, with the caption as its notes.
 */
export function captionExtraction(
  post: CaptionPost,
  pageUrl: string,
  pageTitle: string | null,
): RecipeExtraction {
  const recipe = captionRecipe(post.caption);
  const title = post.title ?? recipe.title ?? post.shareTitle ?? pageTitle;
  if (!post.complete || recipe.ingredientCount < MIN_INGREDIENTS) {
    return {
      found: false,
      title,
      ...(recipe.ingredientLines.length > 0 ? { ingredientLines: recipe.ingredientLines } : {}),
      ...(recipe.steps.length > 0 ? { steps: recipe.steps } : {}),
      ...(recipe.text === "" ? {} : { notes: recipe.text }),
    };
  }
  return {
    found: true,
    title: title ?? "",
    ingredientLines: recipe.ingredientLines,
    steps: recipe.steps,
    prepMinutes: null,
    cookMinutes: null,
    totalMinutes: null,
    servings: recipe.servings,
    yieldText: null,
    imageUrls: post.imageUrls,
    tags: [],
    canonicalUrl: post.postUrl ?? pageUrl,
    ...(recipe.text === "" ? {} : { caption: recipe.text }),
  };
}
