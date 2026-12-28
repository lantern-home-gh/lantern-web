// byte-range.ts: reading a request's Range header (RFC 9110, Section 14) against a file's size, for the media route's
// clips, which browsers fetch in pieces.

import type { ByteRange } from "@app/core";

/**
 * The one byte range a request asks for, as RFC 9110 reads `bytes=` ranges: `a-b` (the last offset cut to the file's
 * end), `a-` (from a to the end), or `-n` (the last n bytes). Anything else is ignored, as Section 14.2 allows: a
 * header that doesn't parse, another unit, or several ranges, which a video element never asks for and would need a
 * multipart answer. The file is then sent whole.
 *
 * @param header - The request's Range header, or null without one.
 * @param size - The file's size in bytes.
 * @returns The range to send; `unsatisfiable` for one wholly past the end (a 416); null to send the whole file.
 */
export function parseByteRange(
  header: string | null,
  size: number,
): ByteRange | "unsatisfiable" | null {
  const match = /^bytes=(\d*)-(\d*)$/.exec(header?.trim() ?? "");
  if (match === null) return null;
  const [, first = "", last = ""] = match;
  if (first === "" && last === "") return null;
  if (first === "") {
    // The last n bytes; a file shorter than n is sent whole, as a range from its start.
    const length = Number(last);
    if (length === 0 || size === 0) return "unsatisfiable";
    return { start: Math.max(0, size - length), end: size - 1 };
  }
  const start = Number(first);
  const end = last === "" ? size - 1 : Number(last);
  // A last offset written before the first makes the header invalid, so it is ignored, not refused.
  if (last !== "" && end < start) return null;
  if (start >= size) return "unsatisfiable";
  return { start, end: Math.min(end, size - 1) };
}
