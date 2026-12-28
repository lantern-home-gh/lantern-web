// placeholder.test.ts: the demo's generated pictures are valid PNGs: the signature, each chunk's CRC checked against an
// independent CRC-32, the size in the header and in the pixel data, and the same picture for the same seed.

import { inflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { placeholderPng } from "./placeholder";

/**
 * CRC-32 written out here, so the test doesn't check zlib's CRC with zlib's CRC.
 *
 * @param bytes - The data.
 * @returns Its CRC-32.
 */
function referenceCrc(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) crc = crc & 1 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1;
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/**
 * A PNG's chunks.
 *
 * @param png - The file.
 * @returns Each chunk's type, data, and stored CRC.
 */
function chunks(
  png: Uint8Array,
): { type: string; data: Uint8Array; crc: number; crcInput: Uint8Array }[] {
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
  const found = [];
  for (let offset = 8; offset < png.length;) {
    const length = view.getUint32(offset);
    const type = new TextDecoder().decode(png.subarray(offset + 4, offset + 8));
    found.push({
      type,
      data: png.subarray(offset + 8, offset + 8 + length),
      crc: view.getUint32(offset + 8 + length),
      crcInput: png.subarray(offset + 4, offset + 8 + length),
    });
    offset += 12 + length;
  }
  return found;
}

describe("placeholderPng", () => {
  it("writes a PNG whose every chunk's CRC is right", () => {
    const png = placeholderPng("Lemon Roast Chicken", 64, 48);
    expect([...png.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const parts = chunks(png);
    expect(parts.map((part) => part.type)).toEqual(["IHDR", "IDAT", "IEND"]);
    for (const part of parts) expect(part.crc, part.type).toBe(referenceCrc(part.crcInput));
  });

  it("has the size asked for, as 8-bit RGB rows with no filter", () => {
    const png = placeholderPng("Soup", 30, 20);
    const [header, data] = chunks(png);
    const view = new DataView(
      header?.data.buffer ?? new ArrayBuffer(13),
      header?.data.byteOffset,
      13,
    );
    expect([view.getUint32(0), view.getUint32(4)]).toEqual([30, 20]);
    expect([...(header?.data.subarray(8) ?? [])]).toEqual([8, 2, 0, 0, 0]);
    const pixels = inflateSync(data?.data ?? new Uint8Array());
    expect(pixels.length).toBe(20 * (1 + 30 * 3));
    for (let row = 0; row < 20; row += 1) expect(pixels[row * 91]).toBe(0);
  });

  it("draws the same picture for the same seed, and another for another", () => {
    expect(placeholderPng("Soup", 16, 16)).toEqual(placeholderPng("Soup", 16, 16));
    expect(placeholderPng("Soup", 16, 16)).not.toEqual(placeholderPng("Stew", 16, 16));
  });

  it("refuses sizes out of range", () => {
    expect(() => placeholderPng("x", 0, 10)).toThrow(RangeError);
    expect(() => placeholderPng("x", 5000, 10)).toThrow(RangeError);
    expect(() => placeholderPng("x", 1.5, 10)).toThrow(RangeError);
  });
});
