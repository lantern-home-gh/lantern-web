// source.ts: the one way to a photo's picture, wherever its row says it's kept: the ETag first, which needs nothing
// opened, then the answer to send: whole, one range of it, or a range past its end.

// Whoever calls has already decided that the picture may be sent. A picture that isn't there is a NotFoundError (404),
// and one whose server doesn't answer an UnavailableError (502), so a route never has headers for either.

import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { Readable } from "node:stream";
import { parseMediaKey, type MediaFormat } from "@app/shared";
import { NotFoundError } from "../errors";
import { resolvePhotoPath } from "../files/photos";
import type { Photo } from "../generated/prisma/client";

/** The only types a stored file may be sent as, by format. */
const CONTENT_TYPES: Readonly<Record<MediaFormat, string>> = {
  webp: "image/webp",
  png: "image/png",
  mp4: "video/mp4",
};

/** What a photo's row says about where its picture is kept. */
export type KeptPhoto = Pick<Photo, "storage">;

/**
 * One byte range as a request asks for it, before the picture's size is known: from `start` to `end`, both included
 * (null for the picture's end), or the `last` bytes.
 */
export type AskedRange =
  { readonly start: number; readonly end: number | null } | { readonly last: number };

/** What to send of a picture. An object, so a picture kept elsewhere can be asked for with more than a range. */
export interface PictureRequest {
  /** The range, or null for all of it. */
  readonly range: AskedRange | null;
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
  /** The bytes; null for a 416. A stream that fails partway gives its reader an error, never an early end. */
  readonly body: ReadableStream<Uint8Array> | Uint8Array<ArrayBuffer> | null;
}

/** A picture found, with nothing of it opened yet. */
export interface OpenedPicture {
  /** Changes when the picture does. Known before {@link answer}, so a 304 opens nothing. */
  readonly etag: string;
  /**
   * Answers a request for it.
   *
   * @throws NotFoundError for a picture that turns out not to be there; UnavailableError when its server doesn't answer.
   */
  readonly answer: (request: PictureRequest) => Promise<PictureAnswer>;
}

/**
 * Finds a photo's picture where its row says it's kept.
 *
 * @param photo - The photo's row.
 * @param key - The media key, one the row names.
 * @returns The picture, unopened.
 * @throws NotFoundError for a malformed key or a missing file.
 */
export async function openPicture(photo: KeptPhoto, key: string): Promise<OpenedPicture> {
  // NOTE: nothing marks a photo `immich` or `linked` yet. A household that goes back to this version from a later one
  // has photos that are, and their files stay for a release after they're marked, so those still show.
  switch (photo.storage) {
    case "local":
    case "immich":
    case "linked":
      return openFile(key);
  }
}

/**
 * Finds a picture's file in the data directory.
 *
 * @param key - The media key.
 * @returns The picture, its file closed until the body is first read.
 * @throws NotFoundError for a malformed key or a missing file.
 */
async function openFile(key: string): Promise<OpenedPicture> {
  const parsed = parseMediaKey(key);
  if (parsed === null) throw new NotFoundError("There is no such picture.");
  const file = resolvePhotoPath(key);
  const info = await stat(file).catch(() => null);
  if (!info?.isFile()) throw new NotFoundError("The picture's file is missing.");
  const { size } = info;
  const type = { "Content-Type": CONTENT_TYPES[parsed.format] };
  return {
    etag: `"${size.toString(16)}-${Math.floor(info.mtimeMs).toString(16)}"`,
    answer: ({ range: asked }) => {
      const range = asked === null ? null : rangeWithin(asked, size);
      if (range === "unsatisfiable") {
        const headers = { ...type, "Content-Range": `bytes */${String(size)}` };
        return Promise.resolve({ status: 416, headers, body: null });
      }
      // Streamed from the disk rather than read whole, since a clip may be 100 MB.
      const body = onFirstRead(
        () =>
          Readable.toWeb(createReadStream(file, range ?? undefined)) as ReadableStream<Uint8Array>,
      );
      if (range === null) {
        const headers = { ...type, "Content-Length": String(size) };
        return Promise.resolve({ status: 200, headers, body });
      }
      const headers = {
        ...type,
        "Content-Range": `bytes ${String(range.start)}-${String(range.end)}/${String(size)}`,
        "Content-Length": String(range.end - range.start + 1),
      };
      return Promise.resolve({ status: 206, headers, body });
    },
  };
}

/**
 * The bytes a range covers in a picture of a known size, as RFC 9110 (Section 14.1.2) reads it: an end past the
 * picture's is cut to it, and more last bytes than it has are all of it.
 *
 * @param asked - The range asked for.
 * @param size - The picture's size in bytes.
 * @returns Its first and last bytes' offsets, both included; `unsatisfiable` for a range wholly past the end (a 416).
 */
export function rangeWithin(
  asked: AskedRange,
  size: number,
): { readonly start: number; readonly end: number } | "unsatisfiable" {
  if ("last" in asked) {
    if (asked.last === 0 || size === 0) return "unsatisfiable";
    return { start: Math.max(0, size - asked.last), end: size - 1 };
  }
  if (asked.start >= size) return "unsatisfiable";
  return { start: asked.start, end: Math.min(asked.end ?? size - 1, size - 1) };
}

/**
 * A stream that opens its source only once it's read. Next.js drops the body of an answer to a HEAD, or to a browser
 * that has left, without reading or cancelling it, and a file opened by then would stay open until the process stops.
 *
 * @param open - Opens the source.
 * @returns The stream; cancelling it closes the source, if it was opened.
 */
function onFirstRead(open: () => ReadableStream<Uint8Array>): ReadableStream<Uint8Array> {
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
  return new ReadableStream<Uint8Array>(
    {
      pull: async (controller) => {
        reader ??= open().getReader();
        const { done, value } = await reader.read();
        if (done) controller.close();
        else controller.enqueue(value);
      },
      cancel: (reason) => reader?.cancel(reason),
    },
    // Nothing ahead of a read: the usual mark of one chunk would open the source as the stream is made.
    { highWaterMark: 0 },
  );
}
