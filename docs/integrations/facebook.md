# Facebook

A Facebook link pasted into recipe import (MEAL-3) imports the recipe written in the post's caption, as a TikTok link does (`docs/integrations/tiktok.md`). It isn't a separate integration. The page is fetched like any recipe page (`docs/integrations/recipe-sites.md`): only while an admin has turned on recipe import, through the SSRF guard, once, with Lantern's honest user agent, and without cookies, JavaScript, or an account. There's no key and no API.

## Where the caption is

Checked on 2026-12-06.

- **oEmbed doesn't have it.** Meta's oEmbed has answered without a token since June 2026 ([Meta's announcement](https://developers.facebook.com/blog/post/2026/06/15/tokenless-access-to-meta-oembed-apis/)). `GET https://graph.facebook.com/v25.0/oembed_video?url=<reel link>` (and `oembed_post`) answered that day with only a `<script>` for Facebook's SDK and an empty `<div>` naming the post: no caption.
- **The post's page has it.** A reel (`/reel/<id>/`), a video (`/<page>/videos/<slug>/<id>/`, which canonicalizes to the reel), or a post (`/<page>/posts/<slug>/<id>/`) answers a plain GET, Lantern's user agent included, with a 200 of about 1 MB. Its head has a canonical link on facebook.com, og:image (a JPEG or AVIF on Facebook's CDN), and the caption as og:description or, on some reels, only as `<meta name="description">`.
- **The description is cut off when the caption is long,** ending in "...". The whole caption is then in the page's `<script type="application/json">` blocks, as the `text` of the post's message (`{ text, ranges, ... }`): for a reel at `creation_story.message.text` on the object whose `id` is the reel's, for a post under `node_v2.comet_sections.content.story.message.text`. Suggested reels beside it carry their own messages, and the page's route title can start with the caption and run on with the page's name.

So Lantern doesn't follow a path (`readFacebookPost` in `packages/core/src/recipes/extract/facebook.ts`):

- A description that isn't cut off is the whole caption, line breaks kept.
- A cut-off one is made whole from the longest `text` field in the page's data that starts with it, compared with whitespace flattened, and longer than the description itself (so a copy of the cut description in the data doesn't count). The route title is under another key, and a suggested reel's message starts differently.
- When nothing in the data finishes it, the start is all there is. That never becomes a recipe, since its last ingredients and its steps may be missing: manual entry opens with what was read and the start in the notes, and Read it with AI refuses it (`no_caption`).

Only a page whose canonical link is on facebook.com is read this way, so another site's description is never taken for a caption.

**Links:**
- A share link (`https://www.facebook.com/share/r/…`, `/share/p/…`, `/share/v/…`) wasn't tried with a real one; a made-up one answers a 200 page with no post.
- `l.facebook.com` and `web.facebook.com` redirect to `www.facebook.com`, which the guarded fetch follows.
- `m.facebook.com`, `mbasic.facebook.com`, and `touch.facebook.com` redirect a signed-out reader to Facebook's sign-in instead, so Lantern fetches a link on them from `www.facebook.com` (`fetchableUrl` in `packages/core/src/recipes/fetch.ts`).

The recipe is saved under the canonical link (`https://www.facebook.com/reel/<id>/` for a reel), so the same post pasted again from another link answers `exists`.

The data is Facebook's own and undocumented. When the page changes, the import falls back to the description, then to `no_recipe` with the page's title, and the member types the recipe in.

## Reading the caption

The caption is read by the same rules as a TikTok's (`docs/integrations/tiktok.md`, "Reading the caption"), and the same outcome follows: two ingredients in a whole caption make a recipe, saved and opened in the editor to check, and fewer open manual entry with the caption in the notes. While AI is on, a whole caption written in sentences can be read with AI from manual entry (AI-6).

Fixtures are hand-made pages in this shape (`packages/core/src/recipes/fixtures/README.md`), and the tests never fetch from Facebook.
