# Immich

Immich is a self-hosted photo library. Lantern reads chosen albums from it with an API key (PHO-1; SPEC Section 9, "API key; read-only album access"): it lists the albums, then each linked album's photos and their images. It writes to Immich only to put a relative's approved upload in the album chosen for uploads (PHO-8, below). The connection is off until an admin enters a server address and a key (`PUT /api/v1/integrations/immich`, #603), and the worker's sync (#604) is the only caller after that, besides the album chooser.

Verified on 2026-10-22 (and the video calls on 2026-10-25, at `v2.0.0`, `v3.3.5`, and `main`) against Immich's OpenAPI document, which its documentation publishes as the API reference (`docs.immich.app/api` points to `api.immich.app`, generated from `open-api/immich-openapi-specs.json` in `github.com/immich-app/immich`), read at the tags `v2.0.0`, `v3.0.0`, and `v3.3.5` (the latest release, 2026-10-21), and the release list on GitHub.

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
|`asset.download`|`GET /assets/{id}/original`|

For approved uploads (PHO-8), a key that should take them also needs:

|Permission|For|
|---|---|
|`asset.upload`|`POST /assets`|
|`albumAsset.create`|`PUT /albums/{id}/assets`|
|`asset.update`|`PUT /assets/{id}`, the relative's note as the description|

A missing or wrong key is 401; a key without a permission is 403. Lantern answers both as `immich_unauthorized`.

## Connecting

The connection is the one `immich_server` row: the address, the key encrypted with `crypto.ts` (never sent back, audited, or exported), the server's version, and the sync's state. Saving it tests it first, with `GET /server/version` and then `GET /albums`, the first call that needs the key; a failure is a 422 with the code below. Saving without a key keeps the stored one only for an address on the same origin (scheme, host, and port), so the key never goes to another server this way either. Each linked album is a Lantern album with `immich_album_id` (`docs/decisions/603-immich-connect.md`).

## Address

The API is under `/api` on the server (the document's `servers` entry), for example `http://immich.local:2283/api`. An admin may enter the address with or without `/api`; Lantern adds it when missing (`immichApiBase`). The address is trusted: an admin enters it, and it is usually on the household's own network (SPEC Section 10), so it doesn't go through the SSRF guard. Redirects are followed only on the same host (a proxy's move to HTTPS), at most three, so the key never goes to another server.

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
|`checksum`|base64 SHA-1|yes, to notice a replaced file|
|`originalMimeType`|string|yes|
|`updatedAt`|date-time|yes|
|`isTrashed`|boolean|trashed ones are skipped|
|`visibility`|`timeline`, `archive`, `hidden`, `locked`|`hidden` (a live photo's video part) and `locked` (the locked folder) are skipped|

Trashed photos aren't returned unless `withDeleted` asks for them, which Lantern doesn't; the `isTrashed` and `visibility` checks are a second guard. An album still paging after 100 pages (50,000 photos of a type), or naming a page token seen before, fails as `immich_bad_response` rather than answering part of itself, since the sync takes out every photo a listing lacks (#1359).

### `GET /assets/{id}/thumbnail?size=preview`

Immich's preview rendition (by default 1440 px on the long side, JPEG), as bytes (`application/octet-stream` in the document; the real type is in `content-type`). `size` is also `thumbnail` (250 px) or `fullsize`, which may redirect to the original.

### `GET /assets/{id}/original`

The file as it was uploaded: JPEG, HEIC, PNG, or a camera's raw format.

### `GET /assets/{id}/video/playback`

A video's encoding for playback (operation `playAssetVideo`, `asset.view`, `application/octet-stream` in the document): Immich's transcode, H.264 in MP4 by default, or the original when Immich judged it playable as it is. Lantern keeps this, never `/original`, since an iPhone's HEVC or a camera's own format may not play in a display's browser. A video's `thumbnail?size=preview` is a still from it, which Lantern renders as the clip's poster. The same in 2.0, 3.0, and 3.3.5.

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

The worker's `sync-immich` job is the only caller after the connection test (`packages/core/src/immich/sync.ts`, `docs/decisions/604-immich-sync.md`). Each sync asks for the album list, then each linked album's photos, and only then changes Lantern: a chosen album the list lacks is unchosen, album links follow Immich, and a photo in no chosen album leaves, its files with it. A new photo is downloaded once and rendered, and its checksum kept (and downloaded again, larger, when a larger display pairs, `docs/decisions/664-larger-renditions.md`): its original when Lantern reads the type (`originalMimeType`) and it is within 30 MB and 25 megapixels by `exifInfo`'s `fileSizeInByte`, `exifImageWidth`, and `exifImageHeight`, and otherwise the preview. A download that fails while the server still answers its version is the photo's failure, tried again at the next sync; an answer over 30 MB is the only one taken for a file too large. A healthy server is synced every 15 minutes; a failing one waits 15 minutes, doubling up to four hours, and its code shows in Settings → Integrations. Later changes in Immich follow (`docs/decisions/684-sync-follows-immich.md`): a chosen album's name; a photo's caption (`description`) and date (`fileCreatedAt`); a file replaced in Immich (a new `checksum`), which comes again under a new id; and an original Lantern couldn't read, which is tried once more from the preview.

Short videos (PHO-7, #936) are off until an admin turns them on in Settings → Integrations (`PATCH /api/v1/integrations/immich` with `videos`, which brings the next sync forward). While on, each linked album is searched a second time for `VIDEO`s. A video of 30 seconds or less (`MAX_CLIP_MS`) is kept: its preview rendered as the poster's display and thumbnail stills, and its playback encoding stored beside them as `<id>.clip.mp4`, checked to start with an MP4 `ftyp` box and to be within 100 MB (`MAX_CLIP_BYTES`). Its row is `kind: "video"` with `duration_ms`, and its bytes include the clip. A longer video, or one without a length, is never downloaded, and how many the last sync left out shows under the switch (`skipped_videos`). A playback over 100 MB or not an MP4 is kept as failed, seen by nobody. Turned off, the next sync lists photos alone, so the clips leave the library as any photo no chosen album holds does, their files with them. A clip's poster is never made larger for a larger display.

## Limits and errors

|What|Limit|
|---|---|
|A JSON answer|16 MB, 15 seconds|
|An image|30 MB (`MAX_PHOTO_BYTES`), 60 seconds|
|A video's playback|100 MB (`MAX_CLIP_BYTES`), 120 seconds|

Every failure is an `UnavailableError` (502 from a route) with one of these codes:

|Code|When|
|---|---|
|`immich_unreachable`|a network failure, a timeout, or a 5xx|
|`immich_unauthorized`|401 or 403|
|`immich_not_found`|404 for an album or a photo, or a 400 whose message is `Not found or no <permission> access`, such as an album deleted in Immich|
|`immich_unsupported`|a server older than 2.0|
|`immich_bad_response`|a 404 for the version or the album list, which every Immich answers, so the address is something else's (a mistyped name that wildcard DNS sends to a proxy, #2100); any other status, a redirect to another host, an answer over its limit, or one that doesn't parse|

Immich's access checks answer a record that doesn't exist, or that the key may not see, with **400** `{"message": "Not found or no album.read access"}` (or `asset.view` for a preview), not 404; only `GET /assets/{id}/original` answers a plain 404. Seen on 3.3.5 (below), so Lantern reads that message as `immich_not_found`.

## Checked against a real server

On 2026-10-22 the client ran against Immich 3.3.5 in a throwaway local Docker stack (the release's `docker-compose.yml` without machine learning), with a key holding only the four permissions above: the version, the album list, an album of a JPEG with a description, a HEIC, and a PNG (both search forms, and the cursor and page numbers with a page size of 2), the preview (JPEG) and the original (HEIC), a wrong key (401), an address ending in `/api/`, and a missing album and photo (the 400s above). Taken-at dates came from the files' EXIF. The same day, the sync (#604) brought that album's three photos in once from their originals, JPEG, HEIC, and PNG, with the JPEG's description as its caption, and a second sync downloaded nothing.

## Tests

Tests call the client against `fakeImmich` (`packages/core/src/integrations/immich/test-support.ts`), a fake Immich in the test process that answers both search forms by its version; nothing reaches a real server.
