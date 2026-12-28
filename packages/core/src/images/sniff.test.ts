// sniff.test.ts: a file's type comes from its magic bytes: JPEG, PNG, GIF, WebP, and AVIF pass, and HEIC too for
// library photos; SVG, HTML (even named.jpg), XML, text, TIFF, and an empty file don't, whatever they claimed to be.

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { sniffImage, sniffPhoto } from "./sniff";

const ascii = (text: string) => Uint8Array.from(text, (character) => character.charCodeAt(0));

/**
 * An ISO base media file's `ftyp` box with these brands.
 *
 * @param major - The major brand.
 * @param compatible - The compatible brands.
 * @returns The box's bytes.
 */
function ftyp(major: string, compatible: string[]): Uint8Array {
  const size = 16 + compatible.length * 4;
  const bytes = new Uint8Array(size);
  new DataView(bytes.buffer).setUint32(0, size);
  bytes.set(ascii(`ftyp${major}`), 4);
  compatible.forEach((brand, index) => {
    bytes.set(ascii(brand), 16 + index * 4);
  });
  return bytes;
}

describe("sniffImage", () => {
  it.each([
    ["jpeg", Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10])],
    ["png", Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0])],
    ["gif", ascii("GIF89a\x01\x00")],
    ["gif", ascii("GIF87a\x01\x00")],
    ["webp", ascii("RIFF\x24\x00\x00\x00WEBPVP8 ")],
    ["avif", ftyp("avif", ["mif1", "miaf"])],
    ["avif", ftyp("avis", ["avif"])],
    ["avif", ftyp("mif1", ["avif", "miaf"])],
  ])("recognizes %s", (type, bytes) => {
    expect(sniffImage(bytes)).toBe(type);
  });

  it.each([
    ["an SVG", ascii('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>')],
    ["an SVG with an XML declaration", ascii('<?xml version="1.0"?><svg/>')],
    ["HTML named .jpg", ascii("<!doctype html><html><body>not a picture</body></html>")],
    ["text", ascii("just some text")],
    ["a little-endian TIFF", Uint8Array.from([0x49, 0x49, 0x2a, 0x00, 8, 0, 0, 0])],
    ["a big-endian TIFF", Uint8Array.from([0x4d, 0x4d, 0x00, 0x2a, 0, 0, 0, 8])],
    ["a HEIC", ftyp("heic", ["mif1", "heic"])],
    ["a generic HEIF with HEVC", ftyp("mif1", ["avif", "heic"])],
    ["RIFF that isn't WebP", ascii("RIFF\x24\x00\x00\x00WAVEfmt ")],
    ["an empty file", new Uint8Array(0)],
  ])("refuses %s", (_name, bytes) => {
    expect(sniffImage(bytes)).toBeNull();
  });
});

describe("sniffPhoto", () => {
  it.each([
    ["heic", ftyp("heic", ["mif1", "heic"])],
    ["heic", ftyp("heix", ["mif1"])],
    ["heic", ftyp("mif1", ["heic", "miaf"])],
    // A generic HEIF naming both is HEVC-coded as far as AVIF's check goes, so it goes to libheif.
    ["heic", ftyp("mif1", ["avif", "heic"])],
    ["avif", ftyp("avif", ["mif1", "miaf"])],
    ["jpeg", Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10])],
  ])("recognizes %s", (type, bytes) => {
    expect(sniffPhoto(bytes)).toBe(type);
  });

  it("recognizes the HEIC fixture, which a recipe import refuses", () => {
    const bytes = readFileSync(new URL("fixtures/heic-rotated.heic", import.meta.url)).subarray(
      0,
      64,
    );
    expect(sniffPhoto(bytes)).toBe("heic");
    expect(sniffImage(bytes)).toBeNull();
  });

  it.each([
    ["an SVG", ascii('<svg xmlns="http://www.w3.org/2000/svg"/>')],
    ["a little-endian TIFF", Uint8Array.from([0x49, 0x49, 0x2a, 0x00, 8, 0, 0, 0])],
    ["an MP4 video", ftyp("isom", ["iso2", "mp41"])],
    ["a generic HEIF with no HEVC or AVIF brand", ftyp("mif1", ["miaf"])],
    ["an empty file", new Uint8Array(0)],
  ])("refuses %s", (_name, bytes) => {
    expect(sniffPhoto(bytes)).toBeNull();
  });
});
