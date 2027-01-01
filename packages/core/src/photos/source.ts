// source.ts: the one way to a photo's picture, wherever its row says it's kept, here, in a bucket, with Immich, or with a
// linked household: the ETag first, which needs nothing opened, then the answer to send: all of it, one range, or a 416.

// Whoever calls has already decided that the picture may be sent. A picture that isn't there is a NotFoundError (404),
// and one whose server doesn't answer an UnavailableError (502), so a route never has headers for either. A photo
// that's elsewhere is never written down here: each answer is Immich's own or the linked household's
// (docs/decisions/2164-immich-pictures-live.md, 2168-linked-photos-live.md).

import { createHash } from "node:crypto";
import { parseMediaKey, type MediaFormat } from "@app/shared";
import type { Db } from "../db";
import { NotFoundError, UnavailableError } from "../errors";
import { photoStore } from "../files/photos";
import { rangeWithin, type AskedRange, type Part } from "../files/range";
import { photoName, type FileBody, type FileStore } from "../files/store";
import type { Photo } from "../generated/prisma/client";
import { connectedClient, type ImmichDependencies } from "../immich/connection";
import type { ImmichClient } from "../integrations/immich/client";
import { failure, NotImmichError } from "../integrations/immich/failure";
import type { LiveStill } from "../integrations/immich/live";
import { askLink, type LinkedStillDeps } from "../links/live";
import { createLogger } from "../logger";
import { recordServerError } from "../reports/outbox";

const logger = createLogger("photos");

/** The only types a stored file may be sent as, by format. */
const CONTENT_TYPES: Readonly<Record<MediaFormat, string>> = {
  webp: "image/webp",
  png: "image/png",
  mp4: "video/mp4",
};

/** What a photo's row says about where its picture is kept: the columns a query for one selects. */
export const KEPT_PHOTO = {
  storage: true,
  source: true,
  sourceRef: true,
  sourceChecksum: true,
  linkId: true,
} as const satisfies Partial<Record<keyof Photo, true>>;

/** A row, as far as {@link KEPT_PHOTO} reads it. */
export type KeptPhoto = Pick<Photo, keyof typeof KEPT_PHOTO>;

/** What to send of a picture, and to whom. */
export interface PictureRequest {
  /** The range, or null for all of it. */
  readonly range: AskedRange | null;
  /** Whether only the headers are wanted (a HEAD), which no other server is asked for. */
  readonly head: boolean;
  /**
   * The browser's request. Aborting it closes another server's answer, which would otherwise stay open for good when
   * the browser leaves before the body is read.
   */
  readonly signal: AbortSignal;
}

/** What to send for a picture: HTTP's own parts, since a clip kept elsewhere is answered in ranges by its server. */
export interface PictureAnswer {
  /** 200 with all of it, 206 with the range asked for, or 416 for a range past its end. */
  readonly status: 200 | 206 | 416;
  /**
   * Content-Type, with Content-Length and Content-Range where the size is known. Always written here, never another
   * server's own, which may name the file or set a cookie.
   */
  readonly headers: Readonly<Record<string, string>>;
  /**
   * The bytes; null for a 416, and for a HEAD about a picture kept elsewhere. A stream that fails partway gives its
   * reader an error, never an early end, which a browser would keep as the whole picture.
   */
  readonly body: FileBody | null;
}

/** A picture found, with nothing of it opened yet. */
export interface OpenedPicture {
  /**
   * Changes when the picture does. Known before {@link answer}, so a 304 opens nothing. Null when Lantern can't tell
   * whether it changed, and then no browser may keep it.
   */
  readonly etag: string | null;
  /**
   * Answers a request for it.
   *
   * @throws NotFoundError for a picture that turns out not to be there; UnavailableError when its server doesn't
   *   answer; the request's own abort reason once the browser has left.
   */
  readonly answer: (request: PictureRequest) => Promise<PictureAnswer>;
}

/**
 * Finds a photo's picture where its row says it's kept.
 *
 * Side effects: for a synced photo whose file is gone, {@link noteLostFile}. The answer may call Immich, or a linked
 * household.
 *
 * @param db - The database client, for the connection to Immich and the links.
 * @param photo - The photo's row.
 * @param key - The media key, one the row names.
 * @param deps - What asking another server depends on; tests replace it.
 * @returns The picture, unopened.
 * @throws NotFoundError for a malformed key or a missing file; the disk's own error for a file that can't be read,
 *   unless Immich has the photo too.
 */
export async function openPicture(
  db: Db,
  photo: KeptPhoto,
  key: string,
  deps: ImmichDependencies & LinkedStillDeps = {},
): Promise<OpenedPicture> {
  switch (photo.storage) {
    case "local": {
      // Only a sync that listed the photo keeps a checksum, so Immich had this one. A demo photo, or an upload from
      // before #653, is an `immich` row too, but its asset id is made up and no server should be asked about it.
      const synced = photo.source === "immich" && photo.sourceChecksum !== null;
      const file = await openStored(photoStore(photo.storage), key).catch((error: unknown) => {
        // One that can't be read shows from Immich as a lost one does. For any other photo that's a fault of this
        // server's, and a "not found" would pass it off as a photo that's gone.
        if (synced && !(error instanceof NotFoundError)) return null;
        throw error;
      });
      if (file !== null) return file;
      if (!synced) throw new NotFoundError("The picture's file is missing.");
      noteLostFile(db);
      return openFromImmich(db, photo, key, deps);
    }
    case "immich":
      return openFromImmich(db, photo, key, deps);
    case "bucket":
      return openFromBucket(key);
    case "linked":
      return openFromLink(db, photo, key, deps);
  }
}

/**
 * A picture in the storage bucket, which is asked for it only once it's answered.
 *
 * @param key - The media key.
 * @returns The picture. Its answer throws a NotFoundError only when neither the bucket nor the disk has it.
 * @throws NotFoundError for a malformed key.
 */
function openFromBucket(key: string): OpenedPicture {
  const parsed = parseMediaKey(key);
  if (parsed === null) throw new NotFoundError("There is no such picture.");
  const type = CONTENT_TYPES[parsed.format];
  return {
    // The key itself: its bytes never change, and asking for a version would cost a call for every 304.
    etag: `"${key}"`,
    answer: async ({ range, head, signal }) => {
      // Without its size, which only the bucket knows, and a HEAD may leave out (RFC 9110, Section 9.3.2).
      if (head) return { status: 200, headers: { "Content-Type": type }, body: null };
      const read = await photoStore("bucket").read(photoName(key), { range, signal });
      if (read === null) throw new NotFoundError("The picture's file is missing.");
      return answerOf(type, read);
    },
  };
}

/**
 * Finds a picture among the files Lantern keeps.
 *
 * @param store - Where its row says it is.
 * @param key - The media key.
 * @returns The picture, its file closed until the body is first read; null when there's no such file.
 * @throws NotFoundError for a malformed key; the store's own error for a file it can't get at.
 */
async function openStored(store: FileStore, key: string): Promise<OpenedPicture | null> {
  const parsed = parseMediaKey(key);
  if (parsed === null) throw new NotFoundError("There is no such picture.");
  const name = photoName(key);
  const info = await store.stat(name);
  if (info === null) return null;
  return {
    etag: `"${info.version}"`,
    answer: async ({ range, signal }) => {
      const read = await store.read(name, { range, signal });
      // Removed since it was found.
      if (read === null) throw new NotFoundError("The picture's file is missing.");
      return answerOf(CONTENT_TYPES[parsed.format], read);
    },
  };
}

/** A file or clip as its store or server answered for it. The size is null where Immich doesn't give a clip's. */
type Answered =
  | { readonly status: 200; readonly size: number | null; readonly body: FileBody }
  | (Part & { readonly status: 206; readonly size: number; readonly body: FileBody })
  | { readonly status: 416; readonly size: number | null };

/**
 * The answer for a picture already answered in HTTP's own terms.
 *
 * @param type - Its content type, from the fixed list.
 * @param read - What came back.
 * @returns The answer.
 */
function answerOf(type: string, read: Answered): PictureAnswer {
  if (read.status === 206) {
    return { status: 206, headers: partHeaders(type, read, read.size), body: read.body };
  }
  const headers: Record<string, string> = { "Content-Type": type };
  if (read.status === 416) {
    if (read.size !== null) headers["Content-Range"] = `bytes */${String(read.size)}`;
    return { status: 416, headers, body: null };
  }
  if (read.size !== null) headers["Content-Length"] = String(read.size);
  return { status: 200, headers, body: read.body };
}

/**
 * The answer for a picture whose size and bytes are at hand.
 *
 * @param type - Its content type.
 * @param size - Its size in bytes.
 * @param asked - The range asked for, or null for all of it.
 * @param read - Gives the bytes of a part, or all of them.
 * @returns The answer.
 */
function answerFrom(
  type: string,
  size: number,
  asked: AskedRange | null,
  read: (part?: Part) => NonNullable<PictureAnswer["body"]>,
): PictureAnswer {
  const range = asked === null ? null : rangeWithin(asked, size);
  if (range === "unsatisfiable") {
    const headers = { "Content-Type": type, "Content-Range": `bytes */${String(size)}` };
    return { status: 416, headers, body: null };
  }
  if (range === null) {
    const headers = { "Content-Type": type, "Content-Length": String(size) };
    return { status: 200, headers, body: read() };
  }
  return { status: 206, headers: partHeaders(type, range, size), body: read(range) };
}

/**
 * A 206's headers.
 *
 * @param type - The picture's content type.
 * @param part - The bytes sent.
 * @param size - The whole picture's size.
 * @returns The headers.
 */
function partHeaders(type: string, part: Part, size: number): Record<string, string> {
  return {
    "Content-Type": type,
    "Content-Range": `bytes ${String(part.start)}-${String(part.end)}/${String(size)}`,
    "Content-Length": String(part.end - part.start + 1),
  };
}

/**
 * A picture Immich has, asked for only once it's answered.
 *
 * @param db - The database client, for the connection.
 * @param photo - The photo's row.
 * @param key - The media key.
 * @param deps - What the Immich client depends on.
 * @returns The picture.
 * @throws NotFoundError for a malformed key, or a row without an asset.
 */
function openFromImmich(
  db: Db,
  photo: KeptPhoto,
  key: string,
  deps: ImmichDependencies,
): OpenedPicture {
  const parsed = parseMediaKey(key);
  const assetId = photo.sourceRef;
  if (parsed === null || assetId === null) throw new NotFoundError("There is no such picture.");
  // From the row, since a 304 mustn't wait for Immich: another asset or another file under the key changes it. Hashed,
  // so a browser learns neither. It can't see a preview Immich made again, at a new size say: the photo is the same,
  // and a device that kept the old one goes on showing it.
  const hash = hashOf([key, assetId, photo.sourceChecksum]);
  // A clip has none: until Immich has made its encoding it plays the file as it was sent, and nothing in the row tells
  // the two apart. A browser would join pieces of both, or keep one it can't play for a year.
  const etag = parsed.rendition === "clip" ? null : `"immich-${hash}"`;
  return {
    etag,
    answer: async (request) => {
      try {
        const client = await connectedClient(db, deps);
        if (client === null) throw new NotFoundError("Immich isn't connected.");
        // The type isn't known until Immich sends the picture, and a HEAD may go without it (RFC 9110, Section 9.3.2).
        if (request.head) return { status: 200, headers: {}, body: null };
        const answer = await (parsed.rendition === "clip"
          ? clipFrom(client, assetId, request)
          : stillFrom(client, assetId, parsed.rendition, request));
        outage = null;
        return answer;
      } catch (error) {
        if (error instanceof UnavailableError) throw toldFailure(error, parsed.id);
        throw error;
      }
    },
  };
}

/**
 * A still from Immich, already read whole, so one cut short is an error and never an answer.
 *
 * @param client - The Immich client.
 * @param assetId - The asset.
 * @param rendition - The size a screen asked for.
 * @param request - The request.
 * @returns The answer.
 */
async function stillFrom(
  client: ImmichClient,
  assetId: string,
  rendition: "display" | "thumb",
  request: PictureRequest,
): Promise<PictureAnswer> {
  const size = rendition === "display" ? "preview" : "thumbnail";
  return stillAnswer(await client.openStill(assetId, size, request.signal), request.range);
}

/**
 * The answer for a still that's been read whole.
 *
 * @param still - The still.
 * @param still.bytes - Its bytes.
 * @param still.contentType - Its type.
 * @param range - The range asked for, or null.
 * @returns The answer.
 */
function stillAnswer({ bytes, contentType }: LiveStill, range: AskedRange | null): PictureAnswer {
  return answerFrom(contentType, bytes.byteLength, range, (part) =>
    part === undefined ? bytes : bytes.subarray(part.start, part.end + 1),
  );
}

/**
 * A still a linked household shares (LNK-2), asked for only once it's answered.
 *
 * @param db - The database client, for the link.
 * @param photo - The photo's row.
 * @param key - The media key.
 * @param deps - What asking the other household depends on.
 * @returns The picture.
 * @throws NotFoundError for a malformed key, a clip, which no household shares, or a row without its link.
 */
function openFromLink(db: Db, photo: KeptPhoto, key: string, deps: LinkedStillDeps): OpenedPicture {
  const parsed = parseMediaKey(key);
  const { linkId, sourceRef } = photo;
  if (parsed === null || parsed.rendition === "clip" || linkId === null || sourceRef === null) {
    throw new NotFoundError("There is no such picture.");
  }
  const size = parsed.rendition === "display" ? "preview" : "thumbnail";
  return {
    // The other household gives a replaced file a new id, and so a new row and key here.
    etag: `"linked-${hashOf([key, linkId, sourceRef])}"`,
    answer: async ({ range, head, signal }) => {
      const read = await askLink(db, linkId, deps);
      // As from Immich: the type isn't known until the picture comes.
      if (head) return { status: 200, headers: {}, body: null };
      return stillAnswer(await read(sourceRef, size, signal), range);
    },
  };
}

/**
 * A short hash of what a row says of a picture, for an ETag that tells a browser none of it.
 *
 * @param parts - The values.
 * @returns The hash.
 */
function hashOf(parts: readonly (string | null)[]): string {
  return createHash("sha256").update(JSON.stringify(parts)).digest("hex").slice(0, 32);
}

/**
 * A clip from Immich, streamed as it arrives.
 *
 * @param client - The Immich client.
 * @param assetId - The asset.
 * @param request - The request.
 * @returns The answer. Its body holds one of the few places for clips until it's read, cancelled, or the request's
 *   signal aborts.
 */
async function clipFrom(
  client: ImmichClient,
  assetId: string,
  request: PictureRequest,
): Promise<PictureAnswer> {
  return answerOf(CONTENT_TYPES.mp4, await client.openClip(assetId, request.range, request.signal));
}

/** Why Immich can't be asked for pictures now, as last logged; null once it has sent one. */
let outage: string | null = null;

/**
 * The error for a picture Immich didn't give, each with Immich's code.
 *
 * Side effects: a warning in the log: once for an outage, which every picture on every screen runs into, and each time
 * for a picture Lantern can't pass on. No error report: an outage is the household's own, and a screen that was sent
 * nothing it can show reports that itself (image-reports.ts in the web app).
 *
 * @param cause - The client's error.
 * @param photoId - The photo.
 * @returns NotFoundError when Immich answered that it doesn't have the picture, or else the error itself. Something
 *   else answering at Immich's address is an outage too: as a bad answer, every screen would report it as Lantern's.
 */
function toldFailure(cause: UnavailableError, photoId: string): NotFoundError | UnavailableError {
  const error = cause instanceof NotImmichError ? failure("immich_unreachable") : cause;
  const { code = null } = error;
  if (code === "immich_unreachable" || code === "immich_unauthorized") {
    if (outage !== code) logger.warn({ code }, "Immich can't be asked for pictures");
    outage = code;
    return error;
  }
  outage = null;
  if (code === "immich_not_found") {
    return new NotFoundError("Immich doesn't have this picture.", code);
  }
  logger.warn({ code, photoId }, "Immich sent a picture Lantern can't show");
  return error;
}

let lostFileNoted = false;

/**
 * Notes that a synced photo's file is gone from the data directory. It shows from Immich all the same, which would
 * hide a directory that loses files, or that this process can't read while the worker's sync can. Once per process,
 * since a directory that's gone is every photo's.
 *
 * Side effects: a warning in the log, and a server error report while the household sends them.
 *
 * @param db - The database client.
 */
function noteLostFile(db: Db): void {
  if (lostFileNoted) return;
  lostFileNoted = true;
  logger.warn("A synced photo's file is missing, so it's shown from Immich");
  const error = new Error("A synced photo's file was missing as it was shown");
  error.name = "MissingPhotoFiles";
  // A report's pattern calls every parameter `:id`; the outbox drops any other without a word.
  void recordServerError(() => db, error, "/api/v1/media/:id");
}
