// test-support.ts: a fake Immich for tests: a fetch answering the calls Lantern makes, from albums and photos a test
// sets, with each version's search form; nothing reaches a real server.

// It follows Immich's OpenAPI document (docs/integrations/immich.md): a server before 3.2 refuses 3.2's search filter
// with a 400, as Immich's validation refuses an unknown property, so a client sending the wrong form fails a test.

import { createHash } from "node:crypto";
import http from "node:http";
import type { AddressInfo } from "node:net";

/** A photo, or another asset, in the fake. */
export interface FakeAsset {
  readonly id: string;
  readonly albumIds: readonly string[];
  readonly type?: "IMAGE" | "VIDEO";
  readonly fileCreatedAt?: string;
  readonly description?: string | null;
  readonly isTrashed?: boolean;
  readonly visibility?: "timeline" | "archive" | "hidden" | "locked";
  /** The bytes its renditions and original answer with, unless the field for one says otherwise. */
  readonly bytes?: Uint8Array;
  readonly thumbnail?: Uint8Array;
  readonly preview?: Uint8Array;
  /** False for a photo Immich hasn't made its preview and thumbnail of: no thumbhash, and a 404 for both. */
  readonly hasPreview?: boolean;
  readonly original?: Uint8Array;
  /** The original's type (`image/jpeg` by default), as the search reports it and the original is sent with. */
  readonly mimeType?: string;
  /** The original's checksum; `sum-<id>` by default. */
  readonly checksum?: string;
  /**
   * The original's size and dimensions, as Immich's EXIF reports them, and the turn that makes it upright (`"6"`);
   * unreported by default. A server from 2.5 also gives the upright dimensions.
   */
  readonly fileSize?: number;
  readonly width?: number;
  readonly height?: number;
  readonly orientation?: string;
  /** A video's length as the search reports it: milliseconds (3.x) or `H:MM:SS.ffffff` (2.x); 12 s by default. */
  readonly duration?: number | string | null;
  /** The bytes a video's playback answers with; a tiny MP4 header by default. */
  readonly clip?: Uint8Array;
}

/** What the fake serves; tests change it between calls. */
export interface FakeImmichState {
  version: { major: number; minor: number; patch: number };
  apiKey: string;
  albums: { id: string; name: string }[];
  assets: FakeAsset[];
  /** Answers a path starting with `path` (under `/api`) with this status instead. */
  fail: { path: string; status: number; message?: string } | null;
  /** Permissions the key lacks, such as `asset.view`: a 403 for the calls that need one, whatever they ask for. */
  lacks: string[];
  /** Sends a whole file to a request for a range, as some proxies do. */
  ignoresRanges: boolean;
  /** Never answers a path starting with `path`, or with `body` sends half of its file and then nothing. */
  stall: { path: string; body: boolean } | null;
  /** How many stalled answers the client closed. */
  closed: number;
  /** Every request received: its method, path with query, whether it carried the key, and what it asked for. */
  readonly requests: {
    method: string;
    path: string;
    keyed: boolean;
    body: unknown;
    range: string | null;
    encoding: string | null;
  }[];
}

const UPDATED = "2031-03-01T10:00:00.000Z";

/**
 * Makes a fake server.
 *
 * @param initial - What it serves; a 3.3.5 server with no albums by default.
 * @returns Its state, its handler for a test server, and a fetch that calls the handler.
 */
export function fakeImmich(initial: Partial<Omit<FakeImmichState, "requests">> = {}): {
  readonly state: FakeImmichState;
  readonly handle: (request: Request) => Promise<Response>;
  readonly fetch: typeof fetch;
} {
  const state: FakeImmichState = {
    version: { major: 3, minor: 3, patch: 5 },
    apiKey: "fake-key",
    albums: [],
    assets: [],
    fail: null,
    lacks: [],
    ignoresRanges: false,
    stall: null,
    closed: 0,
    ...initial,
    requests: [],
  };

  const handle = async (request: Request): Promise<Response> => {
    const url = new URL(request.url);
    const path = url.pathname.replace(/^\/api/, "");
    // A multipart upload is kept as its fields (the file as its name, size, and checksum); anything else sent is JSON.
    const multipart =
      request.headers.get("content-type")?.startsWith("multipart/form-data") === true;
    const body: unknown = multipart
      ? Object.fromEntries(
          await Promise.all(
            // eslint-disable-next-line @typescript-eslint/no-deprecated -- a test fake reading tiny uploads, no stream needed
            [...(await request.formData()).entries()].map(async ([key, value]) => [
              key,
              typeof value === "string"
                ? value
                : {
                    name: value.name,
                    size: value.size,
                    checksum: fakeChecksum(new Uint8Array(await value.arrayBuffer())),
                  },
            ]),
          ),
        )
      : request.method === "POST" || request.method === "PUT"
        ? await request.json()
        : undefined;
    const keyed = request.headers.get("x-api-key") === state.apiKey;
    state.requests.push({
      method: request.method,
      path: `${path}${url.search}`,
      keyed,
      body,
      range: request.headers.get("range"),
      encoding: request.headers.get("accept-encoding"),
    });
    const stalls = state.stall !== null && path.startsWith(state.stall.path);
    if (stalls && state.stall?.body === false) {
      await closedBy(request.signal);
      state.closed += 1;
      throw request.signal.reason;
    }
    if (state.fail !== null && path.startsWith(state.fail.path)) {
      return Response.json(
        { message: state.fail.message ?? "failing" },
        { status: state.fail.status },
      );
    }
    if (path === "/server/version") return Response.json(state.version);
    if (!keyed) {
      return Response.json({ message: "Invalid API key", statusCode: 401 }, { status: 401 });
    }
    // As Immich does, before it looks for what was asked for.
    const permission = permissionFor(path);
    if (permission !== null && state.lacks.includes(permission)) {
      return Response.json(
        { message: `Missing required permission: ${permission}`, statusCode: 403 },
        { status: 403 },
      );
    }
    const file = (bytes: Uint8Array, type: string): Response =>
      stalls
        ? halfOf(bytes, type, request.signal, () => {
            state.closed += 1;
          })
        : fileAnswer(bytes, type, request, state);
    if (path === "/albums" && request.method === "GET") {
      return Response.json(
        state.albums.map((album) => {
          const assets = state.assets.filter((asset) => asset.albumIds.includes(album.id));
          return {
            id: album.id,
            albumName: album.name,
            assetCount: assets.length,
            albumThumbnailAssetId: assets[0]?.id ?? null,
            updatedAt: UPDATED,
            shared: false,
            description: "",
          };
        }),
      );
    }
    if (path === "/search/metadata" && request.method === "POST") return search(state, body);
    // Uploads (PHO-8): a new asset in no album, read back, added to one, and described. As in Immich, a file it has
    // already is a duplicate, whether or not that asset is in the trash.
    if (path === "/assets" && request.method === "POST") {
      const { checksum } = (body as { assetData: { checksum: string } }).assetData;
      const twin = state.assets.find((asset) => asset.checksum === checksum);
      if (twin !== undefined) return Response.json({ id: twin.id, status: "duplicate" });
      const id = `uploaded-${String(state.assets.length + 1)}`;
      state.assets.push({ id, albumIds: [], checksum });
      return Response.json({ id, status: "created" }, { status: 201 });
    }
    const albumAssets = /^\/albums\/([^/]+)\/assets$/.exec(path);
    if (albumAssets !== null && request.method === "PUT") {
      const { ids } = body as { ids: string[] };
      return Response.json(
        ids.map((id) => {
          const index = state.assets.findIndex((asset) => asset.id === id);
          const asset = state.assets[index];
          if (asset === undefined) return { id, success: false, error: "not_found" };
          if (asset.albumIds.includes(albumAssets[1] ?? "")) {
            return { id, success: false, error: "duplicate" };
          }
          state.assets[index] = { ...asset, albumIds: [...asset.albumIds, albumAssets[1] ?? ""] };
          return { id, success: true };
        }),
      );
    }
    const described = /^\/assets\/([^/]+)$/.exec(path);
    if (described !== null && request.method === "GET") {
      const asset = state.assets.find((candidate) => candidate.id === described[1]);
      // The locked folder is kept from every key.
      if (asset === undefined || asset.visibility === "locked") return notFound("asset.read");
      return Response.json(assetAnswer(asset, state.version));
    }
    if (described !== null && request.method === "PUT") {
      const index = state.assets.findIndex((asset) => asset.id === described[1]);
      const asset = state.assets[index];
      if (asset === undefined) return notFound("asset.update");
      state.assets[index] = {
        ...asset,
        description: (body as { description: string }).description,
      };
      return Response.json({ id: asset.id });
    }
    const playback = /^\/assets\/([^/]+)\/video\/playback$/.exec(path);
    if (playback !== null && request.method === "GET") {
      const asset = state.assets.find((candidate) => candidate.id === playback[1]);
      if (asset?.type !== "VIDEO") return notFound("asset.view");
      return file(asset.clip ?? FAKE_CLIP, "video/mp4");
    }
    const image = /^\/assets\/([^/]+)\/(thumbnail|original)$/.exec(path);
    if (image !== null && request.method === "GET") {
      const asset = state.assets.find((candidate) => candidate.id === image[1]);
      // As Immich 3.3.5 answers: the preview through its access check, the original with a plain 404.
      if (asset === undefined && image[2] === "thumbnail") return notFound("asset.view");
      if (asset === undefined) return Response.json({ message: "Not Found" }, { status: 404 });
      const jpeg = new Uint8Array([0xff, 0xd8, 0xff]);
      if (image[2] === "original") {
        return file(asset.original ?? asset.bytes ?? jpeg, asset.mimeType ?? "image/jpeg");
      }
      if (asset.hasPreview === false) {
        return Response.json({ message: "Asset media not found" }, { status: 404 });
      }
      // Without a size, Immich sends the thumbnail.
      const rendition =
        url.searchParams.get("size") === "preview" ? asset.preview : asset.thumbnail;
      return file(rendition ?? asset.bytes ?? jpeg, "image/jpeg");
    }
    return Response.json({ message: "Not found" }, { status: 404 });
  };

  return {
    state,
    handle,
    fetch: (input, init) => handle(new Request(input, init)),
  };
}

/**
 * The permission a call needs, for the reads Lantern makes.
 *
 * @param path - The path under `/api`.
 * @returns The permission, or null for a call the fake doesn't check.
 */
function permissionFor(path: string): string | null {
  if (path === "/albums") return "album.read";
  if (path === "/search/metadata") return "asset.read";
  if (/^\/assets\/[^/]+\/(?:thumbnail|video\/playback)$/.test(path)) return "asset.view";
  return /^\/assets\/[^/]+\/original$/.test(path) ? "asset.download" : null;
}

/**
 * A file as Immich's web server sends one: with its length, and the one range asked for.
 *
 * @param bytes - The file.
 * @param type - Its content type.
 * @param request - The request, for its range.
 * @param state - The fake's state.
 * @returns A 200, a 206, or for a range past the end Immich's own error, with the length in its `Content-Range`.
 */
function fileAnswer(
  bytes: Uint8Array,
  type: string,
  request: Request,
  state: FakeImmichState,
): Response {
  const headers = { "content-type": type, "accept-ranges": "bytes" };
  const size = bytes.byteLength;
  const asked = /^bytes=(\d*)-(\d*)$/.exec(request.headers.get("range") ?? "");
  if (asked === null || state.ignoresRanges) {
    return new Response(new Uint8Array(bytes), {
      headers: { ...headers, "content-length": String(size) },
    });
  }
  const [, first = "", last = ""] = asked;
  const start = first === "" ? Math.max(0, size - Number(last)) : Number(first);
  const end = first === "" || last === "" ? size - 1 : Math.min(Number(last), size - 1);
  if (start >= size) {
    // Express's 416 never gets out: 2.0 answers it as an unknown error, and 3.3 as a file it can't find.
    const [status, message] =
      state.version.major === 2 ? [500, "Internal server error"] : [404, "Not Found"];
    return Response.json(
      { message },
      { status, headers: { "content-range": `bytes */${String(size)}` } },
    );
  }
  return new Response(new Uint8Array(bytes.subarray(start, end + 1)), {
    status: 206,
    headers: {
      ...headers,
      "content-length": String(end - start + 1),
      "content-range": `bytes ${String(start)}-${String(end)}/${String(size)}`,
    },
  });
}

/**
 * An answer that sends half of a file and then nothing, until the client closes it.
 *
 * @param bytes - The file, whose whole length the answer claims.
 * @param type - Its content type.
 * @param signal - The request's.
 * @param onClose - Told once, when the client closes it.
 * @returns The answer.
 */
function halfOf(
  bytes: Uint8Array,
  type: string,
  signal: AbortSignal,
  onClose: () => void,
): Response {
  let open = true;
  const close = () => {
    if (open) onClose();
    open = false;
  };
  const body = new ReadableStream<Uint8Array>({
    start: (controller) => {
      controller.enqueue(new Uint8Array(bytes.subarray(0, Math.ceil(bytes.byteLength / 2))));
      void closedBy(signal).then(() => {
        close();
        controller.error(signal.reason);
      });
    },
    cancel: close,
  });
  return new Response(body, {
    headers: { "content-type": type, "content-length": String(bytes.byteLength) },
  });
}

/**
 * Waits for a request to be aborted.
 *
 * @param signal - The request's signal.
 */
async function closedBy(signal: AbortSignal): Promise<void> {
  if (signal.aborted) return;
  await new Promise((resolve) => {
    signal.addEventListener("abort", resolve, { once: true });
  });
}

/** The start of an MP4: a 24-byte `ftyp` box, which is all the sync checks of a clip. */
export const FAKE_CLIP = new Uint8Array([
  0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d, 0, 0, 2, 0, 0x69, 0x73, 0x6f, 0x6d,
  0x6d, 0x70, 0x34, 0x31,
]);

/**
 * Immich's answer for a record that doesn't exist or that the key may not see: a 400 from its access check.
 *
 * @param permission - The permission the check names.
 * @returns The answer.
 */
function notFound(permission: string): Response {
  return Response.json({ message: `Not found or no ${permission} access` }, { status: 400 });
}

/**
 * A file's checksum as Immich reports it, which an asset a test sets needs for an upload of its file to be a duplicate.
 *
 * @param bytes - The file.
 * @returns Its SHA-1, base64.
 */
export function fakeChecksum(bytes: Uint8Array): string {
  return createHash("sha1").update(bytes).digest("base64");
}

/**
 * An asset as Immich answers it, in a search and by itself.
 *
 * @param asset - The fake's asset.
 * @param version - The fake's release: before 2.5 it gives only the file's own sizes, in the EXIF.
 * @returns Its `AssetResponseDto`, the fields Lantern reads.
 */
function assetAnswer(asset: FakeAsset, version: FakeImmichState["version"]) {
  const turned = /^[5-8]$/.test(asset.orientation ?? "");
  const [width = null, height = null] = turned
    ? [asset.height, asset.width]
    : [asset.width, asset.height];
  return {
    id: asset.id,
    type: asset.type ?? "IMAGE",
    fileCreatedAt: asset.fileCreatedAt ?? "2031-02-14T09:30:00.000Z",
    checksum: asset.checksum ?? `sum-${asset.id}`,
    originalMimeType: asset.mimeType ?? "image/jpeg",
    updatedAt: UPDATED,
    isTrashed: asset.isTrashed ?? false,
    visibility: asset.visibility ?? "timeline",
    thumbhash: asset.hasPreview === false ? null : "1QcSHQRnh493V4dIh4eXh1h4kJUI",
    ...(version.major === 2 && version.minor < 5 ? {} : { width, height }),
    duration:
      asset.type === "VIDEO" ? (asset.duration === undefined ? 12_000 : asset.duration) : null,
    exifInfo: {
      description: asset.description ?? null,
      fileSizeInByte: asset.fileSize ?? null,
      exifImageWidth: asset.width ?? null,
      exifImageHeight: asset.height ?? null,
      orientation: asset.orientation ?? null,
    },
  };
}

/**
 * The search: one album's assets of a type, a page at a time, by page number before 3.2 and by either form after.
 *
 * @param state - The fake's state.
 * @param raw - The request's body.
 * @returns The answer.
 */
function search(state: FakeImmichState, raw: unknown): Response {
  const body = raw as {
    filter?: { albumIds?: { any?: string[] }; type?: { eq?: string } };
    albumIds?: string[];
    type?: string;
    size?: number;
    page?: number;
    cursor?: string;
  };
  const filtered =
    state.version.major > 3 || (state.version.major === 3 && state.version.minor >= 2);
  if (!filtered && (body.filter !== undefined || body.cursor !== undefined)) {
    return Response.json({ message: ["property filter should not exist"] }, { status: 400 });
  }
  const albumId = body.filter?.albumIds?.any?.[0] ?? body.albumIds?.[0];
  const known =
    state.albums.some((album) => album.id === albumId) ||
    state.assets.some((asset) => albumId !== undefined && asset.albumIds.includes(albumId));
  if (albumId !== undefined && !known) return notFound("album.read");
  const type = body.filter?.type?.eq ?? body.type;
  const size = body.size ?? 250;
  const start = body.cursor === undefined ? ((body.page ?? 1) - 1) * size : Number(body.cursor);
  const matches = state.assets.filter(
    (asset) =>
      (albumId === undefined || asset.albumIds.includes(albumId)) &&
      (type === undefined || (asset.type ?? "IMAGE") === type) &&
      asset.isTrashed !== true,
  );
  const items = matches
    .slice(start, start + size)
    .map((asset) => assetAnswer(asset, state.version));
  const more = start + size < matches.length;
  return Response.json({
    albums: { items: [], count: 0, total: 0, facets: [] },
    assets: {
      items,
      count: items.length,
      total: matches.length,
      facets: [],
      nextPage: more && body.cursor === undefined ? String((body.page ?? 1) + 1) : null,
      ...(filtered ? { nextCursor: more ? String(start + size) : null } : {}),
    },
  });
}

/** A fake served over HTTP on 127.0.0.1, for tests of routes that reach Immich with the real fetch. */
export interface ServedFake {
  /** The server's address, such as `http://127.0.0.1:41234`. */
  readonly address: string;
  readonly close: () => Promise<void>;
}

/**
 * Serves a fake's handler on a free port of 127.0.0.1, forwarding only the headers Lantern sends. An answer is sent as
 * the handler gives it, and a client that closes its connection aborts the handler's request.
 *
 * @param handle - The fake's handler.
 * @returns Its address, and how to stop it.
 */
export async function serveFakeImmich(
  handle: (request: Request) => Promise<Response>,
): Promise<ServedFake> {
  const server = http.createServer((incoming, outgoing) => {
    const chunks: Buffer[] = [];
    incoming.on("data", (chunk: Buffer) => chunks.push(chunk));
    incoming.on("end", () => {
      const headers = new Headers();
      // Immich's key, and the other fakes' tokens (list sync's Home Assistant, Grocy, and Mealie).
      for (const name of [
        "x-api-key",
        "authorization",
        "grocy-api-key",
        "content-type",
        "accept",
        "accept-encoding",
        "range",
      ]) {
        const value = incoming.headers[name];
        if (typeof value === "string") headers.set(name, value);
      }
      const body = Buffer.concat(chunks);
      const gone = new AbortController();
      outgoing.on("close", () => {
        if (!outgoing.writableFinished) gone.abort();
      });
      handle(
        new Request(`http://127.0.0.1${incoming.url ?? "/"}`, {
          method: incoming.method,
          headers,
          body: body.length === 0 ? undefined : body,
          signal: gone.signal,
        }),
      )
        .then(async (answer) => {
          outgoing.writeHead(answer.status, Object.fromEntries(answer.headers));
          const reader = answer.body?.getReader();
          for (;;) {
            const chunk = await reader?.read();
            if (chunk?.value === undefined) break;
            outgoing.write(chunk.value);
          }
          outgoing.end();
        })
        .catch(() => {
          // The client closed the connection, or the handler failed: either way there's no more to send.
          outgoing.destroy();
        });
    });
  });
  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });
  return {
    address: `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`,
    close: () =>
      new Promise((resolve) => {
        server.close(() => {
          resolve();
        });
      }),
  };
}
