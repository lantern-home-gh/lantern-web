// process.int.test.ts: re-encoding a photo with the real sharp.

// The pictures are generated here rather than committed: a JPEG with EXIF orientation 6 and GPS, a PNG with alpha, a
// GIF, an AVIF, and a WebP; a PNG whose header claims 30000×30000 (a decompression bomb) is written byte by byte; a
// JPEG is cut in half. Each test has an explicit timeout, since decoding is slow on a busy CI machine.

import { crc32, deflateSync } from "node:zlib";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { MAX_INPUT_PIXELS, makeRenditions } from "./process";
import { sniffImage } from "./sniff";

const TIMEOUT = 30_000;

/**
 * A plain picture in a format.
 *
 * @param width - Pixels.
 * @param height - Pixels.
 * @param format - The encoder.
 * @param alpha - Whether it has an alpha channel.
 * @returns The file.
 */
async function picture(
  width: number,
  height: number,
  format: "jpeg" | "png" | "gif" | "avif" | "webp",
  alpha = false,
): Promise<Uint8Array> {
  const image = sharp({
    create: {
      width,
      height,
      channels: alpha ? 4 : 3,
      background: { r: 200, g: 120, b: 60, alpha: 0.5 },
    },
  });
  return new Uint8Array(await image.toFormat(format).toBuffer());
}

describe("makeRenditions", () => {
  it(
    "MEAL-3: turns an EXIF-rotated photo upright and drops its metadata, GPS included",
    async () => {
      // Stored 400×200, to be shown rotated 90° clockwise: upright it is 200×400.
      const jpeg = await sharp({
        create: { width: 400, height: 200, channels: 3, background: "#c87830" },
      })
        .jpeg()
        .withMetadata({ orientation: 6 })
        .withExif({
          IFD3: {
            GPSLatitudeRef: "N",
            GPSLatitude: "51/1 30/1 0/1",
            GPSLongitudeRef: "W",
            GPSLongitude: "2/1 35/1 0/1",
          },
        })
        .toBuffer();
      const input = await sharp(jpeg).metadata();
      expect(input.orientation).toBe(6);
      expect(input.exif).toBeDefined();

      const { display, thumb } = await makeRenditions(new Uint8Array(jpeg));
      expect([display.width, display.height]).toEqual([200, 400]);
      const output = await sharp(display.bytes).metadata();
      expect([output.format, output.width, output.height]).toEqual(["webp", 200, 400]);
      expect(output.exif).toBeUndefined();
      expect(output.orientation).toBeUndefined();
      expect((await sharp(thumb.bytes).metadata()).exif).toBeUndefined();
    },
    TIMEOUT,
  );

  it.each([
    ["a PNG with alpha", 2000, 1000, "png", true, [1600, 800]],
    ["a GIF", 640, 480, "gif", false, [640, 480]],
    ["an AVIF", 3200, 2400, "avif", false, [1600, 1200]],
    ["a WebP", 1000, 2000, "webp", false, [800, 1600]],
  ] as const)(
    "MEAL-3: renders %s within 1600 px, never enlarged, and a 480×360 thumbnail",
    async (_name, width, height, format, alpha, expected) => {
      const bytes = await picture(width, height, format, alpha);
      expect(sniffImage(bytes)).toBe(format);
      const { display, thumb } = await makeRenditions(bytes);
      expect([display.width, display.height]).toEqual(expected);
      expect([thumb.width, thumb.height]).toEqual([480, 360]);
      expect(sniffImage(display.bytes)).toBe("webp");
      expect(sniffImage(thumb.bytes)).toBe("webp");
    },
    TIMEOUT,
  );

  // A tiny file whose header claims 900 megapixels: decoding it would take gigabytes. sharp refuses from the header.
  it(
    "refuses a decompression bomb before decoding it",
    async () => {
      const chunk = (type: string, data: Uint8Array) => {
        const out = new Uint8Array(12 + data.length);
        const view = new DataView(out.buffer);
        view.setUint32(0, data.length);
        out.set(
          Uint8Array.from(type, (character) => character.charCodeAt(0)),
          4,
        );
        out.set(data, 8);
        view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
        return out;
      };
      const header = new Uint8Array(13);
      new DataView(header.buffer).setUint32(0, 30_000);
      new DataView(header.buffer).setUint32(4, 30_000);
      header.set([8, 0, 0, 0, 0], 8);
      const bomb = Uint8Array.from([
        ...[0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
        ...chunk("IHDR", header),
        ...chunk("IDAT", deflateSync(new Uint8Array(30_001 * 4))),
        ...chunk("IEND", new Uint8Array(0)),
      ]);
      expect(bomb.length).toBeLessThan(1000);
      expect(30_000 * 30_000).toBeGreaterThan(MAX_INPUT_PIXELS);
      await expect(makeRenditions(bomb)).rejects.toMatchObject({
        name: "UnreadableImageError",
        reason: "too_large",
      });
    },
    TIMEOUT,
  );

  it(
    "refuses a truncated JPEG",
    async () => {
      const jpeg = await picture(800, 600, "jpeg");
      await expect(
        makeRenditions(jpeg.subarray(0, Math.floor(jpeg.length / 2))),
      ).rejects.toMatchObject({ name: "UnreadableImageError", reason: "corrupt" });
    },
    TIMEOUT,
  );

  it(
    "processes one picture at a time, and carries on after a failure",
    async () => {
      const good = await picture(300, 200, "png");
      const results = await Promise.allSettled([
        makeRenditions(good),
        makeRenditions(new Uint8Array([0xff, 0xd8, 0xff, 0x00])),
        makeRenditions(good),
      ]);
      expect(results.map((result) => result.status)).toEqual([
        "fulfilled",
        "rejected",
        "fulfilled",
      ]);
    },
    TIMEOUT,
  );
});
