// extract.ts: a recipe draft from a page: the page's schema.org Recipe in JSON-LD, else in microdata, its values
// cleaned and within the recipe box's limits.

// When the page has neither, a TikTok, Instagram, Facebook, or YouTube post's caption (post.ts), or else its title and
// whatever its headings show, for manual entry. Pure: the HTML is already fetched (fetch.ts), and nothing here touches
// the network (docs/integrations/recipe-sites.md).

import { headingFallback } from "./fallback";
import { loadParse5 } from "./html";
import { chooseRecipe, collectNodes, hasType, parseJsonLd, referenceResolver } from "./jsonld";
import {
  LIMITS,
  cleanLine,
  imageUrls,
  ingredientLines,
  instructionSteps,
  parseMinutes,
  parseYield,
  recipeTags,
  resolveHttp,
  type ExtractedStep,
} from "./normalize";
import { readFacebookPost } from "./facebook";
import { readInstagramPost } from "./instagram";
import { microdataRecipes } from "./microdata";
import { readPage, type PageFacts } from "./page";
import { captionExtraction, type CaptionPost } from "./post";
import { readTikTokPost } from "./tiktok";
import { readYouTubePost } from "./youtube";

/** What a page gave: a recipe draft, or only its title. */
export type RecipeExtraction =
  | {
      readonly found: true;
      readonly title: string;
      readonly ingredientLines: readonly string[];
      readonly steps: readonly ExtractedStep[];
      readonly prepMinutes: number | null;
      readonly cookMinutes: number | null;
      readonly totalMinutes: number | null;
      readonly servings: number | null;
      readonly yieldText: string | null;
      /** Largest first; the import downloads the first that works. */
      readonly imageUrls: readonly string[];
      readonly tags: readonly string[];
      /** The page's canonical link, or else its final address: the recipe's source. */
      readonly canonicalUrl: string;
      /** A post's caption, hashtags out, the recipe was read from; absent for a page with recipe data. */
      readonly caption?: string;
    }
  | {
      readonly found: false;
      readonly title: string | null;
      /** Lines under an "Ingredients" heading, to prefill manual entry; absent when none was found. */
      readonly ingredientLines?: readonly string[];
      /** Steps under a "Method" heading or the like; absent when none was found. */
      readonly steps?: readonly ExtractedStep[];
      /** A post's caption, which may hold the recipe in words the reading missed; absent for other pages. */
      readonly notes?: string;
    };

/**
 * The social post a page shows: a TikTok's, else a YouTube video's, else an Instagram post's, else a Facebook post's.
 *
 * @param page - The page's facts.
 * @param base - The page's base address, for relative links.
 * @param canonicalUrl - Its canonical link, resolved, or else its final address.
 * @returns The post, or null for a page that isn't one of those posts.
 */
function postOf(page: PageFacts, base: string, canonicalUrl: string): CaptionPost | null {
  return (
    (page.tiktokData === null ? null : readTikTokPost(page.tiktokData, base)) ??
    (page.youtubeData === null
      ? null
      : readYouTubePost(page.youtubeData, canonicalUrl, page.ogImage, base)) ??
    readInstagramPost(page.jsonData, base) ??
    readFacebookPost({ ...page, canonicalUrl }, base)
  );
}

/**
 * The social post a page shows, for reading its caption with AI (AI-6) when the caption rules found no recipe.
 *
 * @param html - The page, decoded.
 * @param pageUrl - Its final address, after redirects.
 * @returns The post with its caption and cover, or null for a page that isn't a TikTok, Instagram, Facebook, or YouTube
 *   post.
 */
export async function captionPostOf(html: string, pageUrl: string): Promise<CaptionPost | null> {
  const page = readPage(await loadParse5(), html);
  const base = resolveHttp(page.baseHref, pageUrl) ?? pageUrl;
  return postOf(page, base, resolveHttp(page.canonicalHref, base) ?? pageUrl);
}

/**
 * Reads a recipe from a page.
 *
 * @param html - The page, decoded.
 * @param pageUrl - Its final address, after redirects: the base for relative links, and how the page's own recipe is
 *   told from others it links to.
 * @returns The draft from JSON-LD, else microdata, else a social post's caption; or `found: false` with the page's
 *   title (og:title, twitter:title, then `<title>`) and any ingredient lines and steps under its headings, or a
 *   caption's lines and the caption.
 */
export async function extractRecipe(html: string, pageUrl: string): Promise<RecipeExtraction> {
  const parse5 = await loadParse5();
  const page = readPage(parse5, html);
  // Relative links resolve against the page's <base>, as a browser resolves them.
  const base = resolveHttp(page.baseHref, pageUrl) ?? pageUrl;
  const canonicalUrl = resolveHttp(page.canonicalHref, base) ?? pageUrl;
  const pageTitle =
    [page.ogTitle, page.twitterTitle, page.title]
      .map((title) => cleanLine(parse5, title).slice(0, LIMITS.title))
      .find((title) => title !== "") ?? null;
  const nodes = collectNodes(page.jsonLd.map(parseJsonLd).filter((block) => block !== undefined));
  const jsonLdRecipes = nodes.filter((node) => hasType(node, "Recipe"));
  // JSON-LD first: a page with both formats usually keeps JSON-LD the more complete (Google prefers it).
  const recipes =
    jsonLdRecipes.length > 0 ? jsonLdRecipes : microdataRecipes(parse5, page.document);
  if (recipes.length === 0) {
    const post = postOf(page, base, canonicalUrl);
    if (post !== null) return captionExtraction(post, pageUrl, pageTitle);
    const fallback = headingFallback(parse5, page.document);
    return {
      found: false,
      title: pageTitle,
      ...(fallback.ingredientLines.length > 0 ? { ingredientLines: fallback.ingredientLines } : {}),
      ...(fallback.steps.length > 0 ? { steps: fallback.steps } : {}),
    };
  }

  const deref = referenceResolver(nodes);
  const recipe = chooseRecipe(recipes, [pageUrl, canonicalUrl], deref);
  const prepMinutes = parseMinutes(recipe.prepTime);
  const cookMinutes = parseMinutes(recipe.cookTime);
  // Google asks for totalTime alone or with both others; a page with only prep and cook gets their sum.
  const total = parseMinutes(recipe.totalTime);
  const totalMinutes =
    total ?? (prepMinutes !== null && cookMinutes !== null ? prepMinutes + cookMinutes : null);
  const { servings, yieldText } = parseYield(parse5, recipe.recipeYield);
  return {
    found: true,
    title:
      cleanLine(parse5, recipe.name ?? recipe.headline).slice(0, LIMITS.title) || (pageTitle ?? ""),
    ingredientLines: ingredientLines(parse5, recipe.recipeIngredient ?? recipe.ingredients),
    steps: instructionSteps(parse5, recipe.recipeInstructions, deref),
    prepMinutes,
    cookMinutes,
    totalMinutes,
    servings,
    yieldText,
    imageUrls: imageUrls(
      recipe.image,
      [recipe.thumbnailUrl, page.ogImage, page.twitterImage],
      base,
      deref,
    ),
    tags: recipeTags(parse5, [recipe.recipeCategory, recipe.recipeCuisine, recipe.keywords]),
    canonicalUrl,
  };
}
