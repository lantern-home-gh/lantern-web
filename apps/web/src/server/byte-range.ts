// byte-range.ts: reading a request's Range header (RFC 9110, Section 14) for the media route's clips, which browsers
// fetch in pieces. Whoever has the clip sets the range against its size (source.ts in @app/core).

import type { AskedRange } from "@app/core";

/**
 * The one byte range a request asks for, as RFC 9110 reads `bytes=` ranges: `a-b`, `a-` (from a to the end), or `-n`
 * (the last n bytes). Anything else is ignored, as Section 14.2 allows: a header that doesn't parse, another unit, or
 * several ranges, which a video element never asks for and would need a multipart answer. The file is then sent whole.
 *
 * @param header - The request's Range header, or null without one.
 * @returns The range asked for; null to send the whole file.
 */
export function parseByteRange(header: string | null): AskedRange | null {
  const match = /^bytes=(\d*)-(\d*)$/.exec(header?.trim() ?? "");
  if (match === null) return null;
  const [, first = "", last = ""] = match;
  if (first === "") return last === "" ? null : { last: Number(last) };
  const start = Number(first);
  const end = last === "" ? null : Number(last);
  // A last offset written before the first makes the header invalid, so it is ignored, not refused.
  return end !== null && end < start ? null : { start, end };
}
