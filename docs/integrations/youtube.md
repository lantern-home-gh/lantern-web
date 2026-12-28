# YouTube

A YouTube link pasted into recipe import (MEAL-3) imports the recipe written in the video's description, as a TikTok link imports one from its caption (`docs/integrations/tiktok.md`). Shorts are the usual case, but any video's description is read the same way. It isn't a separate integration. The page is fetched like any recipe page (`docs/integrations/recipe-sites.md`): only while an admin has turned on recipe import, through the SSRF guard, once, with Lantern's honest user agent, and without cookies, JavaScript, or an account. There's no key and no API.

## Where the description is

Checked on 2026-12-09.

- **oEmbed doesn't have it.** `GET https://www.youtube.com/oembed?url=<video link>&format=json` answered with the title, the channel, a 480×360 thumbnail, and the embed's `<iframe>`, but no description.
- **The Data API needs a key.** [`videos.list`](https://developers.google.com/youtube/v3/docs/videos/list) (last updated 2026-12-03) gives the description as [`snippet.description`](https://developers.google.com/youtube/v3/docs/videos), up to 5,000 characters. Public videos "work with an API key", which a household would have to get from Google Cloud. It isn't worth that for one field the page already has.
- **The video's page has it.** Each of these links answers a plain GET, Lantern's user agent included, by ending on www.youtube.com with a 200 of 1.3 to 2.4 MB:
  - `youtube.com/shorts/<id>`, with or without the app's `?is=` or `?si=` share token.
  - `m.youtube.com/shorts/<id>`, which redirects to `?app=desktop`.
  - `youtu.be/<id>`, which redirects to `/watch?v=<id>`.
  - `www.youtube.com/watch?v=<id>`.

  A Short's page has `<link rel="canonical" href="https://www.youtube.com/shorts/<id>">` whichever link was pasted. The og:description is cut off with "...". The whole description is in the inline script `var ytInitialPlayerResponse = {…};`, which may go on with other statements after the object:

|Field|What it holds|What Lantern reads|
|---|---|---|
|`videoDetails.videoId`|The video's id, 11 characters|The source link|
|`videoDetails.title`|The video's title, with its emoji and hashtags|The recipe's title, without them|
|`videoDetails.shortDescription`|The whole description, with its line breaks, for a Short and any other video alike|The caption|
|`microformat.playerMicroformatRenderer.thumbnail.thumbnails`|The cover in the video's own shape (portrait for a Short) at two sizes; og:image is the larger|The photo: the largest first, then og:image|
|`videoDetails.thumbnail.thumbnails`|Frames at YouTube's fixed landscape sizes, up to `maxresdefault`. A Short's are pillarboxed with a blurred copy of itself|The photo, after the cover, the largest first|

The recipe is saved under `https://www.youtube.com/shorts/<id>` when the page's canonical link is a Short's, and `https://www.youtube.com/watch?v=<id>` otherwise, so the same video pasted again from another share link answers `exists`.

The data is YouTube's own and undocumented, so it's read leniently against only the fields above (`readYouTubePost` in `packages/core/src/recipes/extract/youtube.ts`). The object is found by matching its braces outside strings rather than by where the script ends. It's read only on a page whose canonical link is on youtube.com. When the shape changes, the page reads as one without a post. The import then answers `no_recipe` with the page's own title, and the member types the recipe in. The same happens when YouTube answers with its "Sign in to confirm you're not a bot" page, whose player data has no `videoDetails`. YouTube shows that page mostly to data centres' addresses, so a hosted server may meet it where a household's own server at home won't. From the EU, YouTube may send a reader without cookies to its consent page first; that wasn't tried.

## Reading the description

The description is read by the same rules as a TikTok's caption (`docs/integrations/tiktok.md`, "Reading the caption"), and the same outcome follows. Two ingredients make a recipe, which is saved and opened in the editor to check. Fewer open manual entry with the description in the notes. While AI is on, a description written in sentences can be read with AI from manual entry (AI-6). The video's own title is the recipe's in both cases, since a description often starts with a call to subscribe rather than the dish's name.

Many Shorts' descriptions hold no recipe. They link to the creator's site ("Full recipe: https://…"), say it's in a pinned comment (which isn't in the page), or are empty. Those open manual entry with the title, the description and its links kept in the notes.

Fixtures are hand-made pages in this shape (`packages/core/src/recipes/fixtures/README.md`), and the tests never fetch from YouTube.
