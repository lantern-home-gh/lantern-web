# Recipe sites

Adding a recipe from a link (MEAL-3) fetches the page a member pasted, and later the image it names, and reads the recipe out of it. There is no provider and no API: any site may be pasted, so Lantern behaves as a polite, honest browser that reads one page. Nothing is fetched until a member submits a link, and nothing at all when an admin has turned link import off (SPEC Section 9, "Recipe websites").

The recipe is read from the page's schema.org `Recipe` in JSON-LD, else in microdata, else from a TikTok, Instagram, or Facebook post's caption or a YouTube video's description (`docs/integrations/tiktok.md`, `instagram.md`, `facebook.md`, `youtube.md`), else, for manual entry only, from its headings (below).

## Turning it on, and what one import does

Recipe import is off until an admin turns on **Add recipes from links** in Settings → Household (`recipeImport`, `docs/decisions/243-recipe-import.md`; whether it should start on is #292). While off, `POST /api/v1/recipes/import-url` answers 422 `import_disabled` and nothing is fetched. Settings → Integrations shows it as on or off.

One import, in one request under a 20-second deadline (`importRecipeFromUrl` in `packages/core/src/meals/import.ts`):

1. Permission (`activities.write`), then the switch, then the limits: 20 per person or display per hour, two at a time.
2. The link: http(s), at most 2,048 characters. A link the household already has (tracking removed) answers `exists`, with nothing fetched.
3. The page (below), then the recipe read from it. With none, `no_recipe` answers the title, the link, and any lines and steps under its headings; nothing is saved. A page whose canonical link is already in the box also answers `exists`.
4. Up to two of the page's images, best first, each downloaded through the SSRF guard with the page as Referer (8 seconds, 15 MB, `docs/decisions/240-image-pipeline.md`), sniffed, and re-encoded. If none works, the recipe is saved without a photo (`photo: "failed"`).
5. The recipe, under the page's canonical link; servings the page doesn't give are 4, flagged `servingsGuessed`.

## The request

`fetchRecipePage` in `packages/core/src/recipes/fetch.ts`, through `createGuardedFetch` (`docs/decisions/112-ssrf-guard.md`, `235-guarded-fetch-final-url.md`):

|Header|Value|Why|
|---|---|---|
|`Accept`|`text/html,application/xhtml+xml;q=0.9,*/*;q=0.1`|A page, not an API answer|
|`Accept-Language`|The household's locale, then its language, such as `en-GB,en;q=0.9,*;q=0.5`|A site with translations answers in the household's language|
|`User-Agent`|`Lantern/<version> (self-hosted family hub; recipe import)`|Honest: a site that refuses it is respected, and the member types the recipe in instead|
|`Accept-Encoding`|`gzip, deflate, br`|Set by the guarded fetch, which decodes the body|

- **One GET per import**, following up to 5 redirects, each checked by the SSRF guard on a new connection. The address it ends on (`finalUrl`) is the base for the image's address and the recipe's source link.
- **No cookies, no JavaScript, no retries.** A page that builds its recipe in the browser imports as a title only, and the member fills in the rest.
- **robots.txt** isn't consulted: a member's one-off request for one page is a browser visit, not crawling.

## Limits

- **10 seconds** for the whole fetch, through `AbortSignal.any` with the import's own signal.
- **8 MB** of page, refused up front by `Content-Length` and otherwise counted as it arrives, after decompression (`readCappedBytes`).
- **HTML or XHTML only.** A response with another Content-Type is refused; one without a Content-Type is accepted when it starts with a doctype or an `<html>` tag.
- **Charset** from the Content-Type header, then a byte-order mark, then a `<meta>` in the first 1024 bytes, then UTF-8 (`decodeText`); many older recipe sites serve windows-1252.

## Reading the recipe

`extractRecipe(html, pageUrl)` in `packages/core/src/recipes/extract/` parses the page with parse5 (`docs/decisions/237-html-parser.md`) and reads the `application/ld+json` scripts. It touches no network; the image is downloaded later, by the import.

Checked on 2026-10-19 against schema.org's pages for [Recipe](https://schema.org/Recipe), [HowToStep](https://schema.org/HowToStep), [HowToSection](https://schema.org/HowToSection), [ImageObject](https://schema.org/ImageObject), and [Duration](https://schema.org/Duration) (release V30.1, 2026-09-16), and Google's [Recipe structured data](https://developers.google.com/search/docs/appearance/structured-data/recipe) guide (last updated 2026-09-08).

|Property|schema.org says|What Lantern reads|
|---|---|---|
|`name`|Text (Thing)|The title, at most 200 characters; else `headline`; else the page's og:title, twitter:title, or `<title>`|
|`recipeIngredient`|ItemList, PropertyValue, or Text; supersedes `ingredients`|A list of text (a PropertyValue's `name`), or one text of lines; `ingredients` when `recipeIngredient` is missing. At most 200 lines of 500 characters|
|`recipeInstructions`|CreativeWork, ItemList, or Text|Text, one step per line; HowToStep; HowToSection; ItemList; ListItem (rows below). At most 200 steps of 5,000 characters|
|HowToStep|Under CreativeWork, ItemList, and ListItem: "a step in the instructions", an ordered list of HowToDirection and HowToTip|Its `text` as one step, else each HowToDirection and HowToTip in `itemListElement`, else its `name`. Google: each step may have `name`, `text`, `url`, and `image`, and leaves out step numbers|
|HowToSection|"A sub-grouping of steps"; its steps are in `itemListElement` (strings allowed), its name in `name`|Each step inside gets the section's name as its `section`. Google uses sections only for recipes with several parts|
|`image`|ImageObject or URL (Thing)|Strings, arrays, ImageObjects, and `@id` references to them; below|
|ImageObject|`contentUrl` (the file), `url`, `width` and `height` (Distance or QuantitativeValue), `thumbnail`|`contentUrl`, else `url`; `width` and `height` as numbers, numeric text, or a QuantitativeValue's `value`|
|`thumbnailUrl`|URL (CreativeWork)|A fallback after the recipe's images|
|`prepTime`, `cookTime`, `totalTime`|Duration: "use ISO 8601 duration format". Google: `PT1M`; `cookTime` with `prepTime`; `totalTime` alone or with both|Whole minutes (below); a total missing beside both others is their sum|
|`recipeYield`|QuantitativeValue or Text. Google: the number of servings, with other yields allowed beside it|Servings: the first whole number from 1 to 100; the yield's words: the longest text that is more than a number, at most 100 characters|
|`recipeCategory`, `recipeCuisine`|Text|Tags, in that order|
|`keywords`|DefinedTerm, Text, or URL (CreativeWork). Google: separated by commas, not repeating the category or cuisine|Tags after the category and cuisine, split on commas. At most 8 tags; one over 30 characters is dropped|
|`url`, `@id`, `mainEntityOfPage`|URL; CreativeWork or URL|How the page's own recipe is told from others on it|

**Finding the Recipe.** Every JSON-LD script is parsed; nodes are gathered from the top level, arrays, and `@graph`, `mainEntity`, `mainEntityOfPage`, `itemListElement`, `hasPart`, and a ListItem's `item`. A node is a Recipe when one of its types is, however written: `Recipe`, `recipe`, `schema:Recipe`, `https://schema.org/Recipe`, or one of an array (`["Recipe", "NewsArticle"]`). A value that is only `{"@id": …}` is replaced by the node with that id, one level deep. Of several recipes, the page's own wins: the one whose `url`, `@id`, or `mainEntityOfPage` is the page's address or canonical link (scheme, fragment, and trailing slash ignored); then the first with ingredients; then the first.

**Repairs.** A script that doesn't parse is repaired and parsed again, never evaluated: a byte-order mark and `<!-- -->` or CDATA wrappers are removed, raw control characters inside strings are escaped, trailing commas are dropped, and objects run together become an array. A script that still doesn't parse is skipped.

**Text.** Values pass through parse5 as HTML fragments: every named and numeric entity decodes, tags go, `<br>` and block ends become line breaks, and a second pass runs when that leaves entities or tags (some sites encode twice). Text is then NFC, with each line's whitespace collapsed.

**Durations.** ISO 8601 through Temporal, with spaces removed and case ignored (`pt20m`, `PT 30M`, `PT1.5H`, `P0DT1H20M`, `P1W`), counted from a fixed date; when Temporal refuses one, a loose reading of days, hours, and minutes ("1 hour 30 mins"). Zero, negative, over seven days, or unreadable is no time.

**Images.** Resolved against the page's `<base>`, else its final address; only http and https; each once. Known sizes come first, largest first, where a size is the ImageObject's or a WordPress crop suffix (`-500x375.jpg`), and an unsized original listed beside its crops ranks above them. Then the rest in page order, then `thumbnailUrl`, og:image (or `og:image:url`, `og:image:secure_url`), and twitter:image (or `twitter:image:src`). At most ten; the import tries them in order.

**Microdata.** A page with no JSON-LD Recipe is read for microdata, checked on 2026-10-19 against the [WHATWG microdata section](https://html.spec.whatwg.org/multipage/microdata.html) (last updated 19 October 2026). A page with both formats is read from JSON-LD only.

- **Items** are elements with `itemscope` and an `itemtype` token of `https://schema.org/Recipe`, `http://schema.org/Recipe`, or Google's retired `http://data-vocabulary.org/Recipe`.
- **Properties** follow the spec's crawl: the item's children and the elements its `itemref` ids name, walked down but never into a nested `itemscope` (so an author's `name` stays the author's), each element once (so a looping `itemref` ends), in tree order. An `itemprop` may hold several names; a name written as a URL counts by its last segment.
- **Values** follow the spec's table: a nested item for `itemscope`; `content` for `meta`; `src` for `audio`, `embed`, `iframe`, `img`, `source`, `track`, and `video`; `href` for `a`, `area`, and `link`; `data` for `object`; `value` for `data` and `meter`; `datetime` for `time` (else its text); otherwise the text, kept as HTML for the cleanup above.
- **Recipe readings beyond the spec:** an image's best address comes first, since lazy-loading pages keep a placeholder in `src` (the largest `srcset`, `data-srcset`, or `data-lazy-srcset` candidate, then `data-lazy-src`, `data-src`, `src`; `data:` left out). Instructions split at `li`, else at `p`. An ingredient that is an item (data-vocabulary.org's RecipeIngredient, with `amount` and `name`) is read as its text.
- **Legacy names:** `ingredients` and `ingredient` are `recipeIngredient`, `instructions` is `recipeInstructions`, `yield` is `recipeYield`, and `photo` is `image`.
- The item then reads exactly as a JSON-LD node: one value as itself, several as a list (one only for `name`, `headline`, `description`, the times, `thumbnailUrl`, and `url`).

**No recipe.** A page with neither format gives its title (og:title, twitter:title, then the first HTML `<title>`), so manual entry starts with it. Its headings prefill the rest when they can: the first heading (`h1` to `h6`, or a paragraph that is all bold, up to 60 characters) mentioning "ingredient" followed by a list gives the ingredient lines, and the first saying "instructions", "method", "directions", "steps", or "preparation" gives the steps from the list after it, or its paragraphs up to the next heading. The same limits apply. These lines only prefill the form the member checks; nothing is saved from them alone.

## Error codes

`RECIPE_IMPORT_ERROR_CODES` in `packages/shared/src/api/recipe-import.ts`; each is a 422 from `POST /api/v1/recipes/import-url` with the sentence in `RECIPE_IMPORT_MESSAGES` (`packages/core/src/recipes/messages.ts`) as its detail. The app shows its own words for each.

|Code|When|
|---|---|
|`import_disabled`|An admin turned link import off|
|`too_many_imports`|The household's hourly import limit is spent|
|`invalid_link`|Not an `http` or `https` URL|
|`private_address`|The link, or a redirect, points into a private network that `APP_ALLOW_PRIVATE_FETCH` doesn't list|
|`not_found`|404 or 410|
|`forbidden`|401 or 403: the site refuses Lantern; the message suggests entering the recipe by hand|
|`rate_limited`|429; the message suggests trying later or entering it by hand|
|`timeout`|No complete answer in 10 seconds; suggests entering it by hand|
|`unreachable`|DNS, connection, or TLS failure; suggests entering it by hand|
|`too_large`|Over 8 MB|
|`not_html`|Not a web page|
|`server_error`|Any other failing status|

## Tests

The tests never touch the live network (SPEC Section 13): `fetch.test.ts` serves pages from `127.0.0.1` and allowlists it, and the extraction tests read hand-made pages under `packages/core/src/recipes/fixtures/` (its README lists each page's shape and expected values), which Prettier and Git's line-ending conversion leave alone.
