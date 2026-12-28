# TikTok

A TikTok link pasted into recipe import (MEAL-3) imports the recipe written in the video's caption. It isn't a separate integration. The page is fetched like any recipe page (`docs/integrations/recipe-sites.md`): only while an admin has turned on recipe import, through the SSRF guard, once, with Lantern's honest user agent, and without cookies, JavaScript, or an account. There's no key and no API.

## Where the caption is

Checked on 2026-10-26.

- **oEmbed doesn't have it.** TikTok's [Embed Videos](https://developers.tiktok.com/doc/embed-videos/) page (last updated 2026-10-23, and marked "will be deprecated soon") documents `GET https://www.tiktok.com/oembed?url=<video link>`. Its answer, documented and as served that day, has no `title`. That field used to carry the caption. It now has only the embed's size, its `<iframe>`, and the video's id.
- **The video page has it.** The page TikTok serves to a plain GET, Lantern's user agent included, is a 200 of about 440 KB. Its data is in `<script id="__UNIVERSAL_DATA_FOR_REHYDRATION__" type="application/json">`, with each `/` written as `\u002F`. The post is at `__DEFAULT_SCOPE__["webapp.video-detail"].itemInfo.itemStruct`:

|Field|What it holds|What Lantern reads|
|---|---|---|
|`id`|The post's id, digits|The source link|
|`contents[].desc`|The caption, one entry per line; a blank line is an empty entry|The caption, its entries joined by line breaks|
|`desc`|The caption with its lines joined by spaces|The caption when `contents` is missing, broken up again before bullets, step numbers, and headings|
|`author.uniqueId`|The author's handle|The source link|
|`video.originCover`, `video.cover`|The cover as signed CDN addresses (JPEG). `cover` may be the copy with TikTok's logo|The photo: `originCover` first, then `cover`|
|`imagePost.images[].imageURL.urlList`|A photo post's pictures|The first picture, after the covers|

`shareMeta.title` ("Name on TikTok") stands in for the title when the caption has none.

A share link (`https://www.tiktok.com/t/…`) answers one redirect to the post's page, carrying share tracking (`_r`, `_t`); `vm.tiktok.com` links weren't tried. The guarded fetch follows it as it does any redirect. The recipe is saved under `https://www.tiktok.com/@<author>/video/<id>` (or `/photo/<id>`), so the same post pasted again from another share link answers `exists`.

The data is TikTok's own and undocumented, so it's read leniently against only the fields above (`readTikTokPost` in `packages/core/src/recipes/extract/tiktok.ts`). When the shape changes, or a post is private or removed (the page then has no `itemInfo`), the page reads as one without a post. The import then answers `no_recipe` with the page's own title, and the member types the recipe in.

## Reading the caption

`captionRecipe` in `packages/core/src/recipes/extract/caption.ts` goes through the lines in order, for Instagram's and Facebook's captions and YouTube's descriptions too (`docs/integrations/instagram.md`, `facebook.md`, `youtube.md`). Creators rarely write headings, so each line's marker decides what it is:

- **Removed first:** invisible characters (TikTok puts byte-order marks before some lines' words), a line's trailing hashtags, and the `#` of a hashtag inside a sentence.
- **Skipped:** a line holding a web address (`https://…` or `www.…`), such as "Full recipe: https://…" or an affiliate link, and a line saying only the servings ("Serves 2", "Makes 12 cookies"). They stay in the notes.
- **Headings:** a line starting with "Ingredients", "What you'll need", "Method", "Instructions", "Directions", "Steps", "Preparation", "Procedure", or "How to make" is a heading. It may be followed by emoji, "(serves 4)", or a colon and an inline list, which is split at commas or step numbers. A sentence that starts with one of those words ("Steps to the best weekend ever") isn't a heading.
- **Steps:** a numbered line ("1.", "2)", "3 - ", "Step 4:", "5️⃣") is a step. Under an Ingredients heading it's a numbered ingredient instead. An amount isn't a number: "1 lb.", "2-4 cloves", "10-12 sheets", and "1.5 cups" are ingredients. Nor is a number joined to a word by a dash, as in a title's "5-Minute Ramen". Once the steps start, every later line is a step, except a heading or a section.
- **Ingredients:** a line marked by a bullet (`-`, `•`, `*`, `✅`, …), by an amount, or by an emoji ("🧄 3 cloves garlic") is an ingredient. An emoji line written as a sentence of five words or more ("📌 Full recipe is in the pinned comment.") doesn't start the ingredients.
- **Sections:**
  - A short line (60 characters or fewer) that ends in a colon, or has emoji on both ends ("🧀 Ricotta Topping 🧀"), starts a section. An ingredient section becomes a line ending in a colon, as the recipe box reads one. A step section names the steps after it.
  - In an ingredient list with no heading, a short unmarked line that starts a block followed by marked lines is a section too. Under an Ingredients heading it's a section only before lines starting with a bullet or an emoji ("For Topping" before "• Soy sauce"), since before lines marked by their amounts alone it may be an ingredient ("Salt").
- **The title:** the first line, unless it's already part of the recipe, without the emoji at its ends. A first line starting with minutes, hours, or ingredients ("5-Minute", "15 Minute", "30 mins", "3 Ingredient") is the title, not an amount. So is a first line starting with any amount when the line after it is the creator talking, a line too long to be an ingredient ("10 Layer Lasagne" before "This is the one we make every Sunday…"). Later lines before the recipe are the creator's introduction and are skipped. When the caption has an Ingredients heading, every line before it but the title is the introduction, even one starting with a number ("5 minutes, one pan…") or ending in a colon ("Recipe below:").
- **Servings:** "serves 4", "makes 12", "Servings: 6", or "4 portions" anywhere in the caption, from 1 to 100. A caption without one gets the box's usual 4, flagged.

**Outcome:**
- **Imported:** a caption with at least two ingredients is saved as a recipe, like a page's. It opens in the editor to be checked, with no times and no tags; hashtags are mostly reach (#fyp) rather than what a household would file a recipe under.
- **Not imported:** a caption with fewer answers `no_recipe`. Manual entry gets the title, any lines found, and the caption itself in the notes (`notes` on the answer), since a caption may hold the recipe in words no rule reads.

Fixtures are hand-made pages in this shape (`packages/core/src/recipes/fixtures/README.md`), and the tests never fetch from TikTok.

## Reading the caption with AI (AI-6)

A caption written in sentences ("Boil 200g spaghetti… melt 3 tbsp butter…") has no lines the rules read. While AI is on, a member can ask for it to be read by the AI provider (`POST /api/v1/recipes/import-url/ai`, `readRecipeWithAi` in `packages/core/src/meals/import.ts`; `docs/decisions/1012-caption-ai.md`).
- **Same as a link import:** the switch, the permission, the page fetch, the cover, and the save.
- **What's sent:** the provider is sent the caption alone (`readRecipeText` in `packages/core/src/ai/recipe-text.ts`).
- **The checks:** the answer has to keep to the caption's words. Every ingredient shares a word with it, servings run from 1 to 100, and the box's limits apply. Otherwise it's asked for again once, naming what was wrong.
- **The outcome:** the recipe is saved straight away, audited `recipe.import` with `ai: true`, and opened in the editor to check. The tests read recorded answers (`packages/core/src/ai/fixtures/README.md`, Captions) and the fixture `tiktok-prose.html`.
