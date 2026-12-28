# Instagram

An Instagram link pasted into recipe import (MEAL-3) imports the recipe written in the post's caption, as a TikTok link does (`docs/integrations/tiktok.md`). It isn't a separate integration. The page is fetched like any recipe page (`docs/integrations/recipe-sites.md`): only while an admin has turned on recipe import, through the SSRF guard, once, with Lantern's honest user agent, and without cookies, JavaScript, or an account. There's no key and no API.

## Where the caption is

Checked on 2026-12-06.

- **oEmbed doesn't have it.** Meta's [oEmbed](https://developers.facebook.com/docs/instagram-platform/oembed) has answered without a token since June 2026 ([Meta's announcement](https://developers.facebook.com/blog/post/2026/06/15/tokenless-access-to-meta-oembed-apis/)). `GET https://graph.facebook.com/v25.0/instagram_oembed?url=<post link>` answered that day with only the embed's size and its `<blockquote>` HTML, whose text is "View this post on Instagram". The `title` that used to carry the caption is gone.
- **The post's page has it.** A reel (`/reel/<code>/`) or photo post (`/p/<code>/`), with or without the app's `?igsh=` share token, answers a plain GET, Lantern's user agent included, with a 200 of about 900 KB. It has no og:description. The post is in one of its `<script type="application/json">` blocks, with each `/` written as `\/` and everything past ASCII as `\uXXXX`, at `xig_polaris_media.if_not_gated_logged_out`, inside a Relay payload whose path changes with Instagram's builds:

|Field|What it holds|What Lantern reads|
|---|---|---|
|`code`|The post's short code|The source link|
|`caption.text`|The whole caption, with its line breaks|The caption|
|`product_type`|`clips` for a reel; `feed` or `carousel_container` for a photo post|Whether the link is `/reel/` or `/p/`|
|`image_versions2.candidates[].url`|The cover or first picture at several sizes, largest first, as signed CDN addresses|The photo: the largest first|
|`display_uri`|The picture the page shows, 640 px|The photo, second|

The same object's `user.polaris_ordered_timeline_connection` holds the author's other posts with their captions; they're never read.

`if_not_gated_logged_out` is null for a post Instagram shows only to people signed in (an age-restricted one, say), and the page then reads as one without a post. A profile page (`/<name>/`) keeps its posts under another key, so a profile link reads as no post too.

The recipe is saved under `https://www.instagram.com/reel/<code>/` or `/p/<code>/`, so the same post pasted again from another share link answers `exists`.

The data is Instagram's own and undocumented, so it's read leniently against only the fields above, wherever the `xig_polaris_media` key sits (`readInstagramPost` in `packages/core/src/recipes/extract/instagram.ts`). When the shape changes, the import answers `no_recipe` with the page's title and the member types the recipe in.

Instagram may show a sign-in page instead to a server it sees asking often, or from a data centre's address. A household's own server at home is neither; a hosted one may meet it.

## Reading the caption

The caption is read by the same rules as a TikTok's (`docs/integrations/tiktok.md`, "Reading the caption"), and the same outcome follows: two ingredients make a recipe, saved and opened in the editor to check, and fewer open manual entry with the caption in the notes. While AI is on, a caption written in sentences can be read with AI from manual entry (AI-6).

Fixtures are hand-made pages in this shape (`packages/core/src/recipes/fixtures/README.md`), and the tests never fetch from Instagram.
