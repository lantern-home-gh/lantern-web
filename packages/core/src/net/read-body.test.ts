// read-body.test.ts: reading a fetched body: the size cap, counted after decompression; and the charset, from the
// header, a byte-order mark, a meta tag, or UTF-8, in that order, so a windows-1252 recipe page reads correctly.

import { gzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { BodyTooLargeError, decodeText, readCappedBytes } from "./read-body";

const cafe1252 = Uint8Array.from([0x63, 0x61, 0x66, 0xe9]); // "café" in windows-1252

describe("readCappedBytes", () => {
  it("reads a body under the limit", async () => {
    const bytes = await readCappedBytes(new Response("hello"), 10);
    expect(new TextDecoder().decode(bytes)).toBe("hello");
  });

  // A small compressed body can unpack to far more than its Content-Length; the cap counts what arrives decoded.
  it("trips on a body that grows past the limit once decompressed", async () => {
    const zipped = gzipSync("a".repeat(5000));
    expect(zipped.byteLength).toBeLessThan(100);
    const decoded = new Response(
      new Blob([zipped]).stream().pipeThrough(new DecompressionStream("gzip")),
    );
    await expect(readCappedBytes(decoded, 1000)).rejects.toBeInstanceOf(BodyTooLargeError);
  });
});

describe("decodeText", () => {
  it("uses the header's charset first", () => {
    expect(decodeText(cafe1252, "text/html; charset=windows-1252")).toBe("café");
  });

  it("reads windows-1252 declared only by a meta tag", () => {
    const page = Uint8Array.from([
      ...new TextEncoder().encode('<html><head><meta charset="windows-1252"></head><body>'),
      ...cafe1252,
    ]);
    expect(decodeText(page, "text/html")).toContain("café");
    const httpEquiv = Uint8Array.from([
      ...new TextEncoder().encode(
        '<meta http-equiv="Content-Type" content="text/html; charset=ISO-8859-1">',
      ),
      ...cafe1252,
    ]);
    expect(decodeText(httpEquiv, null)).toContain("café");
  });

  it("lets a byte-order mark win over a meta tag", () => {
    const page = Uint8Array.from([
      0xef,
      0xbb,
      0xbf,
      ...new TextEncoder().encode('<meta charset="windows-1252">café'),
    ]);
    expect(decodeText(page, "text/html")).toContain("café");
  });

  it("falls back to UTF-8, and ignores a charset it doesn't know", () => {
    expect(decodeText(new TextEncoder().encode("café"), null)).toBe("café");
    expect(decodeText(new TextEncoder().encode("café"), "text/html; charset=nonsense")).toBe(
      "café",
    );
  });
});
