# Immich

Immich is a self-hosted photo library. Lantern reads chosen albums from it with an API key (PHO-1; SPEC Section 9, "API key; read-only album access"): it lists the albums, then each linked album's photos and their images. It writes to Immich only to put a relative's approved upload in the album chosen for uploads (PHO-8, below). The connection is off until an admin enters a server address and a key (`PUT /api/v1/integrations/immich`, #603), and after that Lantern calls it from the worker's sync (#604), the album chooser, an approved upload, and the media route for a picture (#2164).

Verified on 2026-10-22 (and the video calls on 2026-10-25, at `v2.0.0`, `v3.3.5`, and `main`) against Immich's OpenAPI document, which its documentation publishes as the API reference (`docs.immich.app/api` points to `api.immich.app`, generated from `open-api/immich-openapi-specs.json` in `github.com/immich-app/immich`), read at the tags `v2.0.0`, `v3.0.0`, and `v3.3.5` (the latest release, 2026-10-21), and the release list on GitHub. The live pictures, ranges, permissions, and sizes (#2162) were checked on 2027-01-01 in Immich's own source at `v2.0.0` and `v3.3.5`.

## Versions

Lantern supports **Immich 2.0 and later**. 2.0 (October 2025) was Immich's first stable release; the API before it changed often, and `GET /server/version` below 2 answers `immich_unsupported`.

Album search has two forms, chosen by the server's version:

|Server|Search body Lantern sends|Next page|
|---|---|---|
|2.0 to 3.1|`albumIds: [id]`, `type: "IMAGE"`, `page`|`assets.nextPage` (a page number as a string, or null)|
|3.2 and later|`filter: { albumIds: { any: [id] }, type: { eq: "IMAGE" } }`, `cursor`|`assets.nextCursor` (a string, or null)|

3.2 deprecated the first form, and 3.3.5 still accepts it. Using the second from 3.2 means a later version that removes the deprecated fields still works.

## Authentication

Every call but the version sends the key in the **`x-api-key`** header (the `api_key` security scheme). An admin makes the key in Immich under Account Settings → API Keys. It needs these permissions, or all:

|Permission|For|
|---|---|
|`album.read`|`GET /albums`|
|`asset.read`|`POST /search/metadata`, and `GET /assets/{id}` for approved uploads|
|`asset.view`|`GET /assets/{id}/thumbnail`, and `GET /assets/{id}/video/playback` for short videos|

For approved uploads (PHO-8), a key that should take them also needs:

|Permission|For|
|---|---|
|`asset.upload`|`POST /assets`|
|`albumAsset.create`|`PUT /albums/{id}/assets`|
|`asset.update`|`PUT /assets/{id}`, the relative's note as the description|

A missing or wrong key is 401; a key without a permission is 403 (`Missing required permission: asset.view`), whatever it asks for, since Immich checks permissions before it looks anything up. Lantern answers both as `immich_unauthorized`.

## Connecting

The connection is the one `immich_server` row: the address, the key encrypted with `crypto.ts` (never sent back, audited, or exported), the server's version, and the sync's state. Saving it tests it first, with `GET /server/version`, then `GET /albums`, the first call that needs the key, and then an album cover's thumbnail, since a key without `asset.view` lists every photo and shows none. Up to three covers are tried when one fails by itself, as a cover whose file Immich 2.0 lost does (a 500). A failure is a 422 with the code below. A cover Immich answers as not found (trashed, or its thumbnail not made yet) passes, because the key was let through. With no cover to ask for (no albums, or only empty ones), Lantern asks for a made-up asset id: a 403 still refuses the key, and any other answer lets the connection be made. Saving without a key keeps the stored one only for an address on the same origin (scheme, host, and port), so the key never goes to another server this way either. Each linked album is a Lantern album with `immich_album_id` (`docs/decisions/603-immich-connect.md`).

## Address

The API is under `/api` on the server (the document's `servers` entry), for example `http://immich.local:2283/api`. An admin may enter the address with or without `/api`; Lantern adds it when missing (`immichApiBase`). On a self-hosted install the address is trusted: an admin enters it, and it is usually on the household's own network (SPEC Section 10). On a hosted one (`APP_PLAN` set) it goes through the SSRF guard (`serviceFetch`, `docs/decisions/1759-hosted-services-guarded.md`). Redirects are followed only on the same host (a proxy's move to HTTPS), at most three and never from HTTPS back to HTTP, so the key goes neither to another server nor in the clear.

## Calls

### `GET /server/version`

No key needed. `{ "major": 3, "minor": 3, "patch": 5 }`; 3.0 adds `prerelease`, and 4.0 is to add `featureLevel`. Lantern reads the three numbers, as the connection test and to choose the search form.

### `GET /albums`

The albums the key's user owns or that are shared with them (no query parameters). Each `AlbumResponseDto`:

|Field|Type|Lantern reads|
|---|---|---|
|`id`|UUID string|yes|
|`albumName`|string|yes, as the name|
|`assetCount`|integer|yes|
|`albumThumbnailAssetId`|UUID string or null|yes|
|`updatedAt`|date-time|yes|
|`description`, `shared`, `albumUsers`, `owner`, `startDate`, `endDate`, …|various|no|

2.0's albums also carry an `assets` array, empty in this list; Lantern ignores it.

### `POST /search/metadata`

One album's photos, a page at a time (`size` 500 of the allowed 1 to 1000), with `withExif: true` for each photo's description. The answer is `{ "albums": {...}, "assets": { "items": [...], "count", "total", "nextPage" | "nextCursor" } }`. Lantern reads each `AssetResponseDto`:

|Field|Type|Lantern reads|
|---|---|---|
|`id`|UUID string|yes|
|`type`|`IMAGE`, `VIDEO`, `AUDIO`, `OTHER`|`IMAGE` is asked for, and `VIDEO` in a second search while Short videos is on; anything else is skipped|
|`duration`|a video's length: `H:MM:SS.ffffff` as a string before 3.0, integer milliseconds (nullable) from 3.0|yes, for a video (`durationMsOf`); one without a length is left out|
|`fileCreatedAt`|date-time (UTC)|yes, as when it was taken: Immich's own order, from the photo's EXIF when it has one|
|`exifInfo.description`|string or null|yes, as the caption; blank is none|
|`checksum`|base64 SHA-1 of the file, or of its path in an external library|yes, to notice a replaced file|
|`fileModifiedAt`|when the file last changed on its disk; a library scan that finds another time reads the file again|yes, to notice a replaced file in an external library (#2167)|
|`updatedAt`|date-time|yes, for how long a photo has waited (Syncing, below)|
|`thumbhash`|base64 string or null|yes, a hash of the preview: null until Immich has made the preview and thumbnail, which are a 404 until then, and another one once a replaced file's preview is made|
|`width`, `height`|integers or null, from 2.5|yes, the size as it's seen|
|`exifInfo.exifImageWidth`, `exifImageHeight`, `orientation`|numbers and a string, or null|the size where the two above are missing: the file's own, swapped for an orientation of 5 to 8|
|`isTrashed`|boolean|trashed ones are skipped|
|`visibility`|`timeline`, `archive`, `hidden`, `locked`|`hidden` (a live photo's video part) and `locked` (the locked folder) are skipped|

Trashed photos aren't returned unless `withDeleted` asks for them, which Lantern doesn't; the `isTrashed` and `visibility` checks are a second guard. An album still paging after 100 pages (50,000 photos of a type), or naming a page token seen before, fails as `immich_bad_response` rather than answering part of itself, since the sync takes out every photo a listing lacks (#1359).

### `GET /assets/{id}/thumbnail?size=preview`

Immich's preview rendition (by default 1440 px on the short side, JPEG), as bytes (`application/octet-stream` in the document; the real type is in `content-type`). `size` is also `thumbnail` (250 px, WebP by default) or `fullsize`, which may redirect to the original, so Lantern never asks for it. Immich makes both without the photo's metadata, its location included. A photo it hasn't made them of yet is a plain 404.

### `GET /assets/{id}/video/playback`

A video's encoding for playback (operation `playAssetVideo`, `asset.view`, `application/octet-stream` in the document): Immich's transcode, H.264 in MP4 by default, or the original when Immich judged it playable as it is. Lantern never asks for `/original`, since an iPhone's HEVC or a camera's own format may not play in a display's browser. A video's `thumbnail?size=preview` is a still from it, shown as the clip's poster. The same in 2.0, 3.0, and 3.3.5. It answers byte ranges as any file Immich sends does (Express's `sendFile`): a 206 with `Content-Range`. Past the end, Immich turns Express's 416 into an error of its own, a 500 in 2.0.0 and a 404 in 3.3.5, but leaves `Content-Range: bytes */<size>` on it, so Lantern reads that header as a 416.

### Live pictures and clips

`openStill` and `openClip` (`packages/core/src/integrations/immich/live.ts`, #2162) read one picture or clip as a screen asks for it, for the connection test, each sync's check, and the media route, which passes them on (`packages/core/src/photos/source.ts`, `docs/decisions/2164-immich-pictures-live.md`). The route asks after its own checks, and never for a HEAD or a 304. It asks for every photo the sync added since #2166, for one stored here before that whose file is missing, and for a picture that names an Immich photo (below).

- A still is read whole, up to 15 MB, and its type comes from its first bytes (JPEG, PNG, GIF, WebP, or AVIF), never from Immich's `content-type`. Anything else is `immich_bad_response`. The media route answers `immich_unreachable` instead when a web page or a redirect to another host comes back, since a proxy's sign-in page is no fault of Lantern's.
- A clip is a stream of the range asked for, written again from its numbers. The answer's `Content-Range` must be that range, or a shorter part of it from the same start. An answer that ignores the range comes back as the whole clip. It must be a video type, start with an MP4 `ftyp` box when it holds the clip's start, and be within 100 MB, and it's passed on as `video/mp4`. A clip cut short ends in an error, never normally, so no browser keeps half of one. The route sends it without an ETag and with `no-cache`, since Immich plays a video's own file until it has made its encoding.
- Both ask for `Accept-Encoding: identity`, which the guarded fetch keeps, since a range of a compressed body is a range of something else.
- Eight stills and sixteen clips are open at once in a process; the next waits up to 10 seconds. Immich has 10 seconds to begin its answer. A clip's next bytes have 20 seconds once the browser asks for them, and a paused player can wait as long as it likes. When Immich doesn't begin an answer, or can't be reached, the next calls fail at once for 10 seconds, or until another call is answered.
- When the browser leaves (the caller's signal), the call throws the signal's own reason rather than an Immich code, and Immich's connection is closed.

## Uploads (PHO-8)

While Immich is connected, an approved upload goes there (`runUploadApproval` in `packages/core/src/uploads/decide.ts`). Checked against Immich's OpenAPI specification at `v2.0.0` and `main` (3.4.0-rc.0), and its upload DTO at both, on 2026-10-29:

- **`POST /assets`,** multipart (`ImmichClient.uploadAsset`):
  - `assetData` is the file as sent, named `<upload id>.<ext>`;
  - `fileCreatedAt` and `fileModifiedAt` are when it was sent. Immich reads when it was taken from the photo's own EXIF.
  - `deviceAssetId` (the upload's id) and `deviceId` (`lantern`) are required by 2.x. 3.x dropped them, and its zod schema drops unknown fields, so both versions get them.
  - 2.x's `metadata` is optional despite its OpenAPI marking.
  - The answer is `{ id, status }`, with `status` `created`, or `duplicate` for a file it already has, whose asset is used.
- **`GET /assets/{id}`** (`ImmichClient.isTrashed`, `asset.read`) reads the asset back before anything else, and Lantern reads `isTrashed`. Immich looks for the same file in its trash too (`getUploadAssetIdByChecksum`), so a duplicate can be a photo it will delete for good and that no search returns. Lantern deletes the original only after this answers `false`, for a created asset as well as a duplicate. Read in Immich's source and OpenAPI documents at `v2.0.0` and `v3.3.5` on 2027-01-01 (#2157), and not tried on a real server.
- **`PUT /albums/{id}/assets`** with `{ ids }` adds it to the album chosen for uploads (`immich_server.uploads_album_id`, one of the chosen albums). Each id's answer is `{ id, success, error? }`, and `duplicate` is no failure.
- **`PUT /assets/{id}`** with `{ description }` sets the note.
- **Then** the next sync is brought forward, and it brings the photo in as any other.
- **A failure** (the codes below) puts the upload back in the queue with its code and keeps the original. No uploads album is `no_uploads_album`, and an asset in Immich's trash is `immich_trashed`. One in the locked folder is `immich_not_found`, since Immich shows those to no key.

## Syncing

The worker's `sync-immich` job keeps the library in step (`packages/core/src/immich/sync.ts`, `docs/decisions/604-immich-sync.md`, `2166-immich-list-only.md`). It keeps the list and downloads no picture. Each sync asks for the album list, then each linked album's photos, then one listed photo's thumbnail, and only then changes Lantern. The thumbnail is there to notice a key that has lost `asset.view`: that sync fails with `immich_unauthorized` and changes nothing. Up to three photos are tried, picked by chance each time, since one whose file Immich lost fails by itself.

A chosen album the list lacks is unchosen, album links follow Immich, and a photo in no chosen album leaves. A healthy server is synced every 15 minutes. A failing one waits 15 minutes, doubling up to four hours, and its code shows in Settings → Integrations. A chosen album's name follows Immich, and so do a photo's caption (`description`), date (`fileCreatedAt`), size, and length (`docs/decisions/684-sync-follows-immich.md`).

A photo joins once Immich can show it, and a replaced file's new picture once Immich has made it:

|What changed in Immich|Lantern waits for|
|---|---|
|A new photo|a `thumbhash`|
|A new video|a `thumbhash`, and 10 minutes since `updatedAt`, since Immich plays the file as it was sent until it has encoded it and nothing it answers says which one that is|
|A file replaced (a new `checksum`)|another `thumbhash`, or a day since `updatedAt`. The photo then gets a new id, and so a new address|

While a photo that changed in the last hour waits, the next sync comes within a minute. One that waits longer, such as a file Immich can't read, is looked at every 15 minutes.

How Immich replaces a file was read in its source at `v2.0.0` and `v3.3.5` on 2027-01-01, and not tried on a server. In 2.x, `PUT /assets/{id}/original` changes the checksum at once. The old preview and `thumbhash` stay until the job that makes new ones has written the files, and that job sets the hash last. 3.0 removed the call, so there a photo's checksum no longer changes.

Short videos (PHO-7, #936) are off until an admin turns them on in Settings → Integrations (`PATCH /api/v1/integrations/immich` with `videos`, which brings the next sync forward). While on, each linked album is searched a second time for `VIDEO`s. A video of 30 seconds or less (`MAX_CLIP_MS`) joins as `kind: "video"` with `duration_ms`. A longer one, or one without a length, is left out, and how many the last sync left out shows under the switch (`skipped_videos`). Turned off, the next sync lists photos alone, so the clips leave the library as any photo no chosen album holds does.

Photos and clips stored here before #2166 are shown from Immich once a sync has listed them, unchanged and with a preview, and Immich has sent the photo's thumbnail and its preview, and a clip's first bytes. It asks for 500 of them after a sync, 8 at a time. So are the avatars and other pictures copied from them (`convertStored` in `packages/core/src/immich/convert.ts`, #2167, `docs/decisions/2167-converting-stored-copies.md`). Their files stay until #2169. Until then, a stored photo whose file is lost shows from Immich too (`docs/decisions/2164-immich-pictures-live.md`).

Avatars, routine pictures, and rewards' pictures can name a photo in Immich (`storage` `immich`, #2165, `docs/decisions/2165-immich-picture-references.md`), which may be in no chosen album by then. After reading the albums, each sync asks for the thumbnail of every such photo it didn't list (`checkPictures` in `packages/core/src/immich/pictures.ts`). A thumbnail makes the picture ready. `immich_not_found` makes it unavailable, but only if `GET /server/version` then answers, since a proxy sends a 404 for everything while Immich is stopped. Any other failure changes nothing and doesn't fail the sync. Immich goes on sending a trashed photo's thumbnail until its trash is emptied. Disconnecting makes them all unavailable, and the first sync after connecting again brings back those Immich has.

## Limits and errors

|What|Limit|
|---|---|
|A JSON answer|16 MB, 15 seconds|
|A live still|15 MB (`MAX_STILL_BYTES`), 10 seconds to begin and 20 for the body|
|A live clip|100 MB (`MAX_CLIP_BYTES`), 10 seconds to begin and 20 for each next piece|

Every failure is an `UnavailableError` (502 from a route) with one of these codes. For a picture, `immich_not_found` is a 404 instead.

|Code|When|
|---|---|
|`immich_unreachable`|a network failure, a timeout, or a 5xx|
|`immich_unauthorized`|401 or 403|
|`immich_not_found`|404 for an album or a photo, or a 400 whose message is `Not found or no <permission> access`, such as an album deleted in Immich|
|`immich_unsupported`|a server older than 2.0|
|`immich_bad_response`|a 404 for the version or the album list, which every Immich answers, so the address is something else's (a mistyped name that wildcard DNS sends to a proxy, #2100); any other status, a redirect to another host or from HTTPS to HTTP, an answer over its limit, or one that doesn't parse|

Immich's access checks answer a record that doesn't exist, or that the key may not see, with **400** `{"message": "Not found or no album.read access"}` (or `asset.view` for a preview), not 404. Seen on 3.3.5 (below), so Lantern reads that message as `immich_not_found`.

## Checked against a real server

On 2026-10-22 the client ran against Immich 3.3.5 in a throwaway local Docker stack (the release's `docker-compose.yml` without machine learning), with a key holding the permissions above and `asset.download`, which Lantern needed then: the version, the album list, an album of a JPEG with a description, a HEIC, and a PNG (both search forms, and the cursor and page numbers with a page size of 2), the preview (JPEG) and the original (HEIC), a wrong key (401), an address ending in `/api/`, and a missing album and photo (the 400s above). Taken-at dates came from the files' EXIF. The same day, the sync (#604) brought that album's three photos in once from their originals, JPEG, HEIC, and PNG, with the JPEG's description as its caption, and a second sync downloaded nothing. Since #2166 the sync downloads none, and that version hasn't been run against a real server.

## Tests

Tests call the client against `fakeImmich` (`packages/core/src/integrations/immich/test-support.ts`), a fake Immich in the test process that answers both search forms by its version, each rendition, byte ranges, and a key without a permission, and can stall before or during an answer and count the ones closed; nothing reaches a real server.
