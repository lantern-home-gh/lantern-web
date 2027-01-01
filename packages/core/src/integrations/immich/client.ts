// client.ts: Immich's API: the server's version, the albums the key can see, an album's photos, a photo's image, and
// an approved upload. Used by the connection test and the sync job (docs/integrations/immich.md).

// On a self-hosted install Immich's address is trusted, unlike a calendar link: an admin enters it, and it is usually
// on the household's own network (SPEC Section 10). On a hosted one it goes through the SSRF guard (`serviceFetch`).
// The key goes only to that host. Pictures read as a screen asks for them are in live.ts.

import { MAX_PHOTO_BYTES, Temporal, type ImmichErrorCode } from "@app/shared";
import * as z from "zod";
import { serviceFetch } from "../../net/guarded-fetch";
import { BodyTooLargeError, decodeText, readCappedBytes } from "../../net/read-body";
import { failure, NoAnswerError, NotImmichError } from "./failure";
import { liveCalls, MAX_CLIP_BYTES, sharedGate, type LiveCalls, type LiveGate } from "./live";

export { MAX_CLIP_BYTES };

/** The oldest major version supported: 2.0 was Immich's first stable release. */
const MIN_MAJOR = 2;

/** Photos asked for per page of a search, of the 1000 Immich allows. */
const PAGE_SIZE = 500;

/**
 * The most pages read for one album, so a server that never stops paging can't hold the sync. An album still paging
 * past it fails as `immich_bad_response` rather than answering part of itself (#1359).
 */
const MAX_PAGES = 100;

/** The most an answer may hold, and how long it may take. */
interface Limit {
  readonly bytes: number;
  readonly ms: number;
}

/** The largest JSON answer read, and how long it may take. */
const JSON_LIMIT: Limit = { bytes: 16 * 1024 * 1024, ms: 15_000 };

/** The largest image read, and how long it may take: the photo pipeline's limit, which every image goes through. */
const IMAGE_LIMIT: Limit = { bytes: MAX_PHOTO_BYTES, ms: 60_000 };

/** The largest clip kept (PHO-7), and how long its download may take. */
const CLIP_LIMIT: Limit = { bytes: MAX_CLIP_BYTES, ms: 120_000 };

/**
 * How Immich words a 400 for a record that doesn't exist or that the key may not see, as its access checks answer for
 * an album or a photo, rather than a 404 (seen on 3.3.5; docs/integrations/immich.md, "Limits and errors").
 */
const NOT_FOUND_MESSAGE = /^Not found or no [\w.]+ access$/;

/** Redirects followed on the same host, such as a proxy's move to HTTPS. */
const MAX_REDIRECTS = 3;

/** A call's method, its body, whether it sends the key (all but the version do), and whether every Immich answers it. */
interface CallInit {
  readonly method?: string;
  readonly body?: unknown;
  /** A multipart body instead of JSON, for an upload; fetch sets its boundary. */
  readonly form?: FormData;
  readonly auth?: boolean;
  /** A call that names no album or photo: a 404 means the address isn't Immich's, not that a record is gone (#2100). */
  readonly everyServer?: boolean;
  /** Headers besides the client's own, or in place of its `accept`. */
  readonly headers?: Readonly<Record<string, string>>;
  /** Whether an answer besides a 2xx is one to return rather than a failure. */
  readonly accepts?: (response: Response) => boolean;
}

/** Where Lantern reaches an Immich server, and the key it uses. */
export interface ImmichConnection {
  /** The server's address, with or without `/api`. */
  readonly address: string;
  readonly apiKey: string;
}

export interface ImmichOptions {
  /** The fetch to use; tests pass `fakeImmich`'s. */
  readonly fetch?: typeof fetch;
  /** The limits on live pictures; the server's shared gate by default. */
  readonly gate?: LiveGate;
}

/** The server's release. */
export interface ImmichVersion {
  readonly major: number;
  readonly minor: number;
  readonly patch: number;
}

/** An album the key can see. */
export interface ImmichAlbum {
  readonly id: string;
  readonly name: string;
  readonly assetCount: number;
  /** The photo Immich shows for the album; null for an empty album. */
  readonly thumbnailAssetId: string | null;
  readonly updatedAt: Temporal.Instant;
}

/** A photo in an album. */
export interface ImmichAsset {
  readonly id: string;
  /** A still, or a video (only when the listing asked for videos). */
  readonly kind: "image" | "video";
  /** A video's length in milliseconds; null for a still, or a video Immich hasn't measured. */
  readonly durationMs: number | null;
  /** When it was taken: Immich's own order for the photo, from its EXIF when it has one. */
  readonly takenAt: Temporal.Instant;
  /** Its description in Immich; null when blank. */
  readonly caption: string | null;
  /** The original file's SHA-1, base64: a new one means the file was replaced. */
  readonly checksum: string;
  readonly mimeType: string | null;
  /** The original's size in bytes; null when Immich didn't read it. */
  readonly fileSize: number | null;
  /** Its width and height in pixels as it's seen, turned upright; null when Immich didn't read them. */
  readonly width: number | null;
  readonly height: number | null;
  /** Whether Immich has made its preview and thumbnail; until then it answers a 404 for both. */
  readonly hasPreview: boolean;
  readonly updatedAt: Temporal.Instant;
}

/** An image's bytes, as Immich sent them. */
export interface ImmichImage {
  readonly bytes: Uint8Array;
  readonly contentType: string | null;
}

/** A relative's approved photo, as it goes to Immich (PHO-8). */
export interface ImmichUpload {
  readonly bytes: Uint8Array;
  /** Its file name, such as `<id>.jpg`. */
  readonly filename: string;
  readonly mimeType: string;
  /** When it was sent; Immich reads when it was taken from the photo's own EXIF. */
  readonly createdAt: Temporal.Instant;
  /** A stable id for Immich's duplicate check, the upload's own. */
  readonly deviceAssetId: string;
}

/**
 * The calls Lantern makes: reading the chosen albums, reading one picture or clip as a screen asks for it
 * ({@link LiveCalls}), and writing only an approved upload (PHO-8).
 */
export interface ImmichClient extends LiveCalls {
  /** The server's version; below 2.0 it throws `immich_unsupported`. Needs no key. */
  version(): Promise<ImmichVersion>;
  /** The albums the key's user owns or that are shared with them. */
  albums(): Promise<ImmichAlbum[]>;
  /**
   * Every photo in an album, in Immich's order, without trashed photos or the locked folder; its videos too with
   * `videos`, after the photos. All of them or a failure, never part: `immich_bad_response` for an album still paging
   * past 50,000 of a type, or naming a page it named before.
   */
  albumAssets(albumId: string, options?: { readonly videos?: boolean }): Promise<ImmichAsset[]>;
  /** A photo's preview rendition, or the original file; a video's preview is a still of it. */
  image(assetId: string, size: "preview" | "original"): Promise<ImmichImage>;
  /** A video's playback encoding (H.264 MP4 by default), up to {@link MAX_CLIP_BYTES}. */
  clip(assetId: string): Promise<ImmichImage>;
  /** Uploads a photo (`asset.upload`); answers its asset's id, an existing one's for a duplicate. */
  uploadAsset(upload: ImmichUpload): Promise<string>;
  /**
   * Whether an asset is in Immich's trash, which Immich empties after a while (`asset.read`). An upload's duplicate can
   * be: Immich looks for the same file there too (#2157). `immich_not_found` for one that's gone or in the locked folder.
   */
  isTrashed(assetId: string): Promise<boolean>;
  /** Adds assets to an album (`albumAsset.create`); one already in it is no failure. */
  addToAlbum(albumId: string, assetIds: readonly string[]): Promise<void>;
  /** Sets an asset's description, Lantern's caption (`asset.update`). */
  setDescription(assetId: string, description: string): Promise<void>;
}

const instant = z.iso.datetime({ offset: true }).transform((value) => Temporal.Instant.from(value));

const versionSchema = z.object({ major: z.int(), minor: z.int(), patch: z.int() });

/** An upload's answer: the asset, `created` or `duplicate` (the same file was there already). */
const uploadedSchema = z.object({ id: z.string().min(1), status: z.string() });

/** One id's outcome when adding assets to an album. */
const bulkIdSchema = z.object({
  id: z.string(),
  success: z.boolean(),
  error: z.string().optional(),
});

const albumSchema = z.object({
  id: z.string().min(1),
  albumName: z.string(),
  assetCount: z.int(),
  albumThumbnailAssetId: z.string().nullable(),
  updatedAt: instant,
});

const assetSchema = z.object({
  id: z.string().min(1),
  type: z.string(),
  // Milliseconds from Immich 3.0; before, a string such as "0:00:12.345678" (docs/integrations/immich.md).
  duration: z.union([z.number(), z.string()]).nullish(),
  fileCreatedAt: instant,
  checksum: z.string(),
  originalMimeType: z.string().optional(),
  updatedAt: instant,
  isTrashed: z.boolean(),
  visibility: z.string(),
  // Made with the preview and thumbnail.
  thumbhash: z.string().nullish(),
  // As the photo is seen; absent before 2.5.
  width: z.number().nullish(),
  height: z.number().nullish(),
  exifInfo: z
    .object({
      description: z.string().nullish(),
      fileSizeInByte: z.number().nullish(),
      exifImageWidth: z.number().nullish(),
      exifImageHeight: z.number().nullish(),
      orientation: z.string().nullish(),
    })
    .nullish(),
});

const searchSchema = z.object({
  assets: z.object({
    items: z.array(assetSchema),
    nextPage: z.string().nullish(),
    nextCursor: z.string().nullish(),
  }),
});

type SearchAnswer = z.output<typeof searchSchema>;

/**
 * The API's base for an address an admin entered: trailing slashes dropped, and `/api` added unless it is there.
 *
 * @param address - The server's address, such as `http://immich.local:2283` or `https://photos.example/api/`.
 * @returns The base, such as `http://immich.local:2283/api`.
 */
export function immichApiBase(address: string): string {
  const trimmed = address.trim().replace(/\/+$/, "");
  return trimmed.endsWith("/api") ? trimmed : `${trimmed}/api`;
}

/**
 * Makes a client for one server. Network calls: only to the connection's address, with the key in `x-api-key`;
 * nothing is written to Immich.
 *
 * @param connection - The server's address and the key.
 * @param options - The fetch to use.
 * @returns The client. Its calls throw `UnavailableError` with an `ImmichErrorCode`.
 */
export function createImmichClient(
  connection: ImmichConnection,
  options: ImmichOptions = {},
): ImmichClient {
  const base = immichApiBase(connection.address);
  const doFetch = options.fetch ?? serviceFetch();
  let knownVersion: Promise<ImmichVersion> | undefined;

  /**
   * Sends one call, following redirects only on the same host.
   *
   * @param path - The path under `/api`, with its query.
   * @param init - The method, headers, and body.
   * @param signal - Ends the call, and its answer's body after it.
   * @returns The successful response, its body unread.
   */
  async function send(path: string, init: CallInit, signal: AbortSignal): Promise<Response> {
    let url = new URL(`${base}${path}`);
    for (let hop = 0; ; hop += 1) {
      let response: Response;
      try {
        // NOTE: redirects by hand: fetch keeps custom headers across a redirect, which would send the key to whatever
        // host a proxy names.
        response = await doFetch(url, {
          method: init.method ?? "GET",
          redirect: "manual",
          signal,
          headers: {
            accept: "application/json, image/*",
            ...init.headers,
            ...(init.auth === false ? {} : { "x-api-key": connection.apiKey }),
            ...(init.body === undefined ? {} : { "content-type": "application/json" }),
          },
          body: init.form ?? (init.body === undefined ? undefined : JSON.stringify(init.body)),
        });
      } catch {
        throw new NoAnswerError();
      }
      const location = response.headers.get("location");
      if (response.status >= 300 && response.status < 400 && location !== null) {
        discard(response);
        const next = redirectTarget(location, url);
        if (next === null || hop >= MAX_REDIRECTS) throw new NotImmichError();
        url = next;
        continue;
      }
      if (response.ok || init.accepts?.(response) === true) return response;
      throw failure(await codeForFailure(response, init.everyServer === true));
    }
  }

  /**
   * One call, its answer read whole.
   *
   * @param path - The path under `/api`, with its query.
   * @param init - The method and body.
   * @param limit - The answer's size and time limits.
   * @returns The successful response's bytes and type.
   */
  async function call(
    path: string,
    init: CallInit,
    limit: Limit,
  ): Promise<{ bytes: Uint8Array; contentType: string | null }> {
    const response = await send(path, init, AbortSignal.timeout(limit.ms));
    try {
      return {
        bytes: await readCappedBytes(response, limit.bytes),
        contentType: response.headers.get("content-type"),
      };
    } catch (error) {
      if (!(error instanceof BodyTooLargeError)) throw failure("immich_unreachable");
      // The cause tells the sync that the file is too large, rather than any other bad answer.
      throw Object.assign(failure("immich_bad_response"), { cause: error });
    }
  }

  /**
   * A call whose answer is JSON, parsed with a schema.
   *
   * @param schema - What the answer must be.
   * @param path - The path under `/api`.
   * @param init - The method and body.
   * @returns The parsed answer.
   */
  async function json<T>(schema: z.ZodType<T>, path: string, init: CallInit = {}): Promise<T> {
    const { bytes, contentType } = await call(path, init, JSON_LIMIT);
    let parsed: unknown;
    try {
      parsed = JSON.parse(decodeText(bytes, contentType));
    } catch {
      throw failure("immich_bad_response");
    }
    const result = schema.safeParse(parsed);
    if (!result.success) throw failure("immich_bad_response");
    return result.data;
  }

  const version = async (): Promise<ImmichVersion> => {
    const found = await json(versionSchema, "/server/version", { auth: false, everyServer: true });
    if (found.major < MIN_MAJOR) throw failure("immich_unsupported");
    return found;
  };

  return {
    ...liveCalls(send, options.gate ?? sharedGate(base)),

    version,

    albums: async () =>
      (await json(z.array(albumSchema), "/albums", { everyServer: true })).map((album) => ({
        id: album.id,
        name: album.albumName,
        assetCount: album.assetCount,
        thumbnailAssetId: album.albumThumbnailAssetId,
        updatedAt: album.updatedAt,
      })),

    albumAssets: async (albumId, { videos = false } = {}) => {
      // Asked once per client; a failure is asked again next time.
      knownVersion ??= version().catch((error: unknown) => {
        knownVersion = undefined;
        throw error;
      });
      // 3.2 added the filter and cursor and deprecated the old fields; each server gets the form it documents.
      const filtered = searchesWithFilter(await knownVersion);
      const assets: ImmichAsset[] = [];
      // One search per type: each server's search takes a single type.
      for (const type of videos ? (["IMAGE", "VIDEO"] as const) : (["IMAGE"] as const)) {
        const seen = new Set<string>();
        let next: string | null = null;
        for (let page = 0; ; page += 1) {
          // The sync takes out every photo a listing lacks, so a listing cut short would remove the photos past the
          // cut: a server still paging after the last page Lantern reads, or naming a page token seen before (which
          // would read the same pages again), fails instead, and the sync then changes nothing.
          if (page === MAX_PAGES || (next !== null && seen.has(next))) {
            throw failure("immich_bad_response");
          }
          if (next !== null) seen.add(next);
          const body = filtered
            ? {
                filter: { albumIds: { any: [albumId] }, type: { eq: type } },
                size: PAGE_SIZE,
                withExif: true,
                ...(next === null ? {} : { cursor: next }),
              }
            : {
                albumIds: [albumId],
                type,
                size: PAGE_SIZE,
                withExif: true,
                page: next === null ? 1 : Number(next),
              };
          // Typed by hand: inferred, it would depend on `next`, which depends on it.
          const found: SearchAnswer = await json(searchSchema, "/search/metadata", {
            method: "POST",
            body,
          });
          assets.push(...found.assets.items.filter((asset) => showable(asset, type)).map(toAsset));
          next = (filtered ? found.assets.nextCursor : found.assets.nextPage) ?? null;
          if (next === null) break;
        }
      }
      return assets;
    },

    image: (assetId, size) =>
      call(
        size === "preview"
          ? `/assets/${encodeURIComponent(assetId)}/thumbnail?size=preview`
          : `/assets/${encodeURIComponent(assetId)}/original`,
        {},
        IMAGE_LIMIT,
      ),

    // Immich's encoding for playback, never the original: an iPhone's HEVC or a camera's own format may not play in
    // a display's browser.
    clip: (assetId) =>
      call(`/assets/${encodeURIComponent(assetId)}/video/playback`, {}, CLIP_LIMIT),
    uploadAsset: async (upload) => {
      // Immich 2.x requires `deviceAssetId` and `deviceId`; 3.x dropped them and ignores unknown fields, so both get
      // them (docs/integrations/immich.md).
      const form = new FormData();
      form.append(
        "assetData",
        new Blob([new Uint8Array(upload.bytes)], { type: upload.mimeType }),
        upload.filename,
      );
      form.append("deviceAssetId", upload.deviceAssetId);
      form.append("deviceId", "lantern");
      form.append("fileCreatedAt", upload.createdAt.toString());
      form.append("fileModifiedAt", upload.createdAt.toString());
      const created = await json(uploadedSchema, "/assets", { method: "POST", form });
      return created.id;
    },

    isTrashed: async (assetId) => {
      // Nothing defaults: an answer that doesn't say, or is about another asset, must fail rather than read as "no".
      const answer = z.object({ id: z.literal(assetId), isTrashed: z.boolean() });
      return (await json(answer, `/assets/${encodeURIComponent(assetId)}`)).isTrashed;
    },

    addToAlbum: async (albumId, assetIds) => {
      const results = await json(
        z.array(bulkIdSchema),
        `/albums/${encodeURIComponent(albumId)}/assets`,
        {
          method: "PUT",
          body: { ids: assetIds },
        },
      );
      // A duplicate means it's in the album already; anything else is a refusal, as a 403 would be.
      if (results.some((result) => !result.success && result.error !== "duplicate")) {
        throw failure("immich_unauthorized");
      }
    },

    setDescription: async (assetId, description) => {
      await json(z.object({ id: z.string() }), `/assets/${encodeURIComponent(assetId)}`, {
        method: "PUT",
        body: { description },
      });
    },
  };
}

/**
 * Whether a server takes 3.2's search filter and cursor.
 *
 * @param version - The server's version.
 * @returns True from 3.2.
 */
function searchesWithFilter(version: ImmichVersion): boolean {
  return version.major > 3 || (version.major === 3 && version.minor >= 2);
}

/**
 * Whether a search result belongs in Lantern: of the type asked for, not trashed, and neither a live photo's hidden
 * video part nor in the locked folder, which Immich keeps from every other view.
 *
 * @param asset - The result.
 * @param type - The type the search asked for.
 * @returns True to keep it.
 */
function showable(asset: z.output<typeof assetSchema>, type: "IMAGE" | "VIDEO"): boolean {
  return (
    asset.type === type &&
    !asset.isTrashed &&
    (asset.visibility === "timeline" || asset.visibility === "archive")
  );
}

/**
 * A video's length in milliseconds, from either of the forms Immich has sent.
 *
 * @param duration - Milliseconds (Immich 3.0 and later), or `H:MM:SS.ffffff` (2.x).
 * @returns The length, or null when there's none or it doesn't read.
 */
export function durationMsOf(duration: number | string | null | undefined): number | null {
  if (typeof duration === "number") return Number.isFinite(duration) ? Math.round(duration) : null;
  const match = /^(\d+):(\d{2}):(\d{2}(?:\.\d+)?)$/.exec(duration ?? "");
  if (match === null) return null;
  const [hours = 0, minutes = 0, seconds = 0] = match.slice(1).map(Number);
  return Math.round(((hours * 60 + minutes) * 60 + seconds) * 1000);
}

/**
 * A search result as Lantern's asset.
 *
 * @param asset - The result.
 * @returns The asset.
 */
function toAsset(asset: z.output<typeof assetSchema>): ImmichAsset {
  const caption = asset.exifInfo?.description?.trim() ?? "";
  // Immich's EXIF sizes are the file's own, before its orientation turns it: 5 to 8 are quarter turns.
  const exif = [asset.exifInfo?.exifImageWidth ?? null, asset.exifInfo?.exifImageHeight ?? null];
  if (/^[5-8]$/.test(asset.exifInfo?.orientation ?? "")) exif.reverse();
  const [exifWidth = null, exifHeight = null] = exif;
  const sized = (asset.width ?? 0) > 0 && (asset.height ?? 0) > 0;
  return {
    id: asset.id,
    kind: asset.type === "VIDEO" ? "video" : "image",
    durationMs: asset.type === "VIDEO" ? durationMsOf(asset.duration) : null,
    takenAt: asset.fileCreatedAt,
    caption: caption === "" ? null : caption,
    checksum: asset.checksum,
    mimeType: asset.originalMimeType ?? null,
    fileSize: asset.exifInfo?.fileSizeInByte ?? null,
    width: sized ? (asset.width ?? null) : exifWidth,
    height: sized ? (asset.height ?? null) : exifHeight,
    hasPreview: (asset.thumbhash ?? null) !== null,
    updatedAt: asset.updatedAt,
  };
}

/**
 * Lets go of an answer that won't be read: an unread body keeps its connection open.
 *
 * @param response - The answer.
 */
function discard(response: Response): void {
  void response.body?.cancel().catch(() => undefined);
}

/**
 * Where a redirect may lead with the key: the same host, over HTTPS or the protocol it came by, so a proxy's move to
 * HTTPS is followed and one that would send the key in the clear isn't.
 *
 * @param location - The redirect's address.
 * @param from - The address that answered it.
 * @returns The next address, or null to refuse it.
 */
function redirectTarget(location: string, from: URL): URL | null {
  const next = URL.parse(location, from.href);
  if (next?.hostname !== from.hostname) return null;
  return next.protocol === "https:" || next.protocol === from.protocol ? next : null;
}

/**
 * The code for a failed answer, whose body is let go.
 *
 * @param response - The answer; a 400's body is read for Immich's not-found message.
 * @param everyServer - Whether every Immich answers the call, so a 404 comes from something else at the address, such
 *   as a proxy a mistyped name reaches through wildcard DNS.
 * @returns The code.
 */
async function codeForFailure(response: Response, everyServer: boolean): Promise<ImmichErrorCode> {
  const { status } = response;
  if (status !== 400) discard(response);
  if (status === 401 || status === 403) return "immich_unauthorized";
  if (status === 404) return everyServer ? "immich_bad_response" : "immich_not_found";
  if (status >= 500) return "immich_unreachable";
  if (status === 400) {
    try {
      const body: unknown = JSON.parse(
        decodeText(await readCappedBytes(response, 64 * 1024), null),
      );
      const message = z.object({ message: z.string() }).safeParse(body).data?.message ?? "";
      if (NOT_FOUND_MESSAGE.test(message)) return "immich_not_found";
    } catch {
      // Not Immich's JSON: an ordinary bad response.
    }
  }
  return "immich_bad_response";
}
