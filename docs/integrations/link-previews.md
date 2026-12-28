# Link previews

A link in a list item's comment (LST-13) shows a preview of its page. There's no provider and no API: any site may be linked, so Lantern reads the page the way a messaging app does. It fetches nothing until an admin turns on **Show previews of links** in Settings → Household (`linkPreviews`, `docs/decisions/2068-link-previews.md`).

## The request

The worker's `fetch-link-previews` job runs as a comment with links is saved, and every minute for links still due (`fetchDueLinkPreviews` in `packages/core/src/lists/link-previews.ts`). It fetches one page at a time, 20 at most a run.

It uses recipe import's fetches, so their limits apply (`docs/integrations/recipe-sites.md`): the SSRF guard on every request and redirect, 10 seconds and 8 MB for a page, 8 seconds and 15 MB for a picture. The user agent is `Lantern/<version> (self-hosted family hub; link preview)`. At most two of a page's pictures are tried.

## What is read

`readLinkPage` in `packages/core/src/lists/link-page.ts`, following the Open Graph protocol (https://ogp.me):

|Field|Read from, in order|
|---|---|
|Title|`og:title`, `twitter:title`, the page's `<title>`, without the site's own name at either end|
|Description|`og:description`, or the description meta on a page that also has a sharing title|
|Site|`og:site_name`; the screens show the link's host without one|
|Picture|`og:image`, `twitter:image`, a schema.org `Product`'s `image`, Amazon's main product image|

A link to a picture itself is its own preview. A page with neither a title nor a picture counts as failed.

## Which sites answered

Checked on 2026-12-26 with Lantern's own user agent. Sites change this without notice.

- **Answered:** Amazon (title and picture, no sharing tags), Wayfair, Schoolhouse, Ruggable, Lamps Plus, YouTube, and Wikipedia. IKEA, Pottery Barn, Rejuvenation, Costco, and Best Buy answered with their home or category pages.
- **Refused (403):** The Home Depot, Lowe's, West Elm, Crate & Barrel, CB2, Build.com, Lumens, and Etsy. Home Depot, Lowe's, and West Elm answered when asked as Facebook's crawler, which Lantern doesn't claim to be. Their links show the site and the product's name from the address.
