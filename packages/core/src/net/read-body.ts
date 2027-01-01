// read-body.ts: reading what a fetched address answered, safely: at most so many bytes, whatever Content-Length
// claims, and as text in the charset the page declares, for calendar feeds and recipe pages.

import { TextDecoder } from "node:util";

/** A body longer than the reader allows. */
export class BodyTooLargeError extends Error {
  /**
   * Creates the error.
   *
   * @param maxBytes - The limit it went past.
   */
  constructor(readonly maxBytes: number) {
    super(`The answer is over ${String(maxBytes)} bytes.`);
    this.name = "BodyTooLargeError";
  }
}

/**
 * Reads a body, stopping at the limit: a server may send no Content-Length, or a wrong one, and a compressed body may
 * grow, so the bytes are counted as they arrive, after decompression.
 *
 * @param response - The response; its body is consumed.
 * @param maxBytes - The most bytes allowed.
 * @returns The bytes.
 * @throws BodyTooLargeError past the limit (the rest is not read).
 */
export async function readCappedBytes(
  response: Response,
  maxBytes: number,
): Promise<Uint8Array<ArrayBuffer>> {
  if (response.body === null) return new Uint8Array();
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = (await reader.read()) as { done: boolean; value?: Uint8Array };
    if (done || value === undefined) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => undefined);
      throw new BodyTooLargeError(maxBytes);
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks);
}

/** How far into a page a `<meta>` charset is looked for, as browsers do. */
const META_WINDOW = 1024;

/**
 * The charset a label names, if TextDecoder knows it.
 *
 * @param label - Such as "windows-1252" or "ISO-8859-1".
 * @returns A decoder, or null for an unknown label.
 */
function decoderFor(label: string): TextDecoder | null {
  try {
    return new TextDecoder(label.trim().replace(/^["']|["']$/g, ""));
  } catch {
    return null;
  }
}

/**
 * Decodes a page as text, in the charset it declares: the Content-Type header's `charset`, then a byte-order mark,
 * then a `<meta charset>` or `<meta http-equiv="Content-Type">` in the first 1024 bytes, then UTF-8.
 *
 * @param bytes - The body.
 * @param contentType - The Content-Type header, or null.
 * @returns The text; characters a charset can't map become U+FFFD.
 */
export function decodeText(bytes: Uint8Array, contentType: string | null): string {
  const declared = /charset\s*=\s*([^;\s]+)/i.exec(contentType ?? "")?.[1];
  const fromHeader = declared === undefined ? null : decoderFor(declared);
  if (fromHeader !== null) return fromHeader.decode(bytes);
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    return new TextDecoder("utf-8").decode(bytes);
  }
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder("utf-16be").decode(bytes);
  // The meta tag is ASCII in every charset a page may declare this way, so latin1 reads it safely.
  const head = new TextDecoder("latin1").decode(bytes.subarray(0, META_WINDOW));
  const meta =
    /<meta[^>]+charset\s*=\s*["']?([\w-]+)/i.exec(head)?.[1] ??
    /<meta[^>]+content\s*=\s*["'][^"']*charset\s*=\s*([\w-]+)/i.exec(head)?.[1];
  const fromMeta = meta === undefined ? null : decoderFor(meta);
  return (fromMeta ?? new TextDecoder("utf-8")).decode(bytes);
}
