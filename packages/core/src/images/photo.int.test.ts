// photo.int.test.ts: the committed fixtures (fixtures/README.md) read with the real libheif-js and sharp: each comes
// out upright at its size with its date, its renditions carry no metadata, and broken or oversized ones are refused.

// Each fixture is a 64×48 picture, red top-left, green top-right, and blue below, stored turned where its format
// records a rotation; the colours at three corners show it came out upright, and a HEIC that also carries EXIF
// orientation 6 shows it wasn't turned twice.

import { readFileSync } from "node:fs";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { decodeHeic } from "./heic";
import { renderPhoto } from "./photo";
import type { Rendition } from "./process";

const TIMEOUT = 30_000;
const heicThread = new URL("./heic-thread.ts", import.meta.url);

/**
 * A fixture's bytes.
 *
 * @param name - Its file name in fixtures/.
 * @returns The file.
 */
function fixture(name: string): Uint8Array {
  return new Uint8Array(readFileSync(new URL(`fixtures/${name}`, import.meta.url)));
}

/**
 * Which colour a rendition shows at three points: top-left, top-right, and bottom-left.
 *
 * @param rendition - The rendition.
 * @returns The dominant channel at each point.
 */
async function corners(rendition: Rendition): Promise<string[]> {
  const { data, info } = await sharp(rendition.bytes).raw().toBuffer({ resolveWithObject: true });
  const at = (x: number, y: number) => {
    const index = (y * info.width + x) * info.channels;
    const [red = 0, green = 0, blue = 0] = data.subarray(index, index + 3);
    if (red > green && red > blue) return "red";
    return green > blue ? "green" : "blue";
  };
  return [at(4, 4), at(info.width - 5, 4), at(4, info.height - 5)];
}

describe("renderPhoto", () => {
  it.each([
    ["heic-rotated.heic", "heic", "2031-12-24T09:15:00Z"],
    ["jpeg-orientation-6.jpg", "jpeg", "2031-07-14T14:20:05Z"],
    ["png-plain.png", "png", null],
    ["webp-plain.webp", "webp", null],
  ])(
    "reads %s upright, with its date and no metadata",
    async (name, type, takenAt) => {
      const photo = await renderPhoto(fixture(name), { heicThread, timeZone: "Europe/London" });
      expect(photo.type).toBe(type);
      expect(photo.takenAt?.toString() ?? null).toBe(takenAt);
      expect([photo.display.width, photo.display.height]).toEqual([64, 48]);
      expect(await corners(photo.display)).toEqual(["red", "green", "blue"]);
      expect([photo.thumb.width, photo.thumb.height]).toEqual([480, 360]);
      for (const rendition of [photo.display, photo.thumb]) {
        const metadata = await sharp(rendition.bytes).metadata();
        expect(metadata.format).toBe("webp");
        expect(metadata.exif).toBeUndefined();
      }
    },
    TIMEOUT,
  );

  it(
    "fits the display rendition to the size it is given, never enlarging it",
    async () => {
      const photo = await renderPhoto(fixture("jpeg-orientation-6.jpg"), {
        heicThread,
        timeZone: "UTC",
        displaySize: 32,
      });
      expect([photo.display.width, photo.display.height]).toEqual([32, 24]);
    },
    TIMEOUT,
  );

  it(
    "refuses a truncated HEIC as corrupt",
    async () => {
      await expect(
        renderPhoto(fixture("heic-truncated.heic"), { heicThread, timeZone: "UTC" }),
      ).rejects.toMatchObject({ name: "UnreadableImageError", reason: "corrupt" });
    },
    TIMEOUT,
  );

  it("refuses a file that isn't a photo before decoding it", async () => {
    const svg = Uint8Array.from('<svg xmlns="http://www.w3.org/2000/svg"/>', (c) =>
      c.charCodeAt(0),
    );
    await expect(renderPhoto(svg, { heicThread, timeZone: "UTC" })).rejects.toMatchObject({
      name: "UnreadableImageError",
      reason: "unsupported",
    });
  });
});

describe("decodeHeic", () => {
  it(
    "refuses a HEIC over the pixel limit before decoding it",
    async () => {
      await expect(
        decodeHeic(fixture("heic-rotated.heic"), { thread: heicThread, maxPixels: 64 * 47 }),
      ).rejects.toMatchObject({ name: "UnreadableImageError", reason: "too_large" });
    },
    TIMEOUT,
  );

  it(
    "gives up on a decode that takes too long",
    async () => {
      await expect(
        decodeHeic(fixture("heic-rotated.heic"), { thread: heicThread, timeoutMs: 1 }),
      ).rejects.toMatchObject({ name: "UnreadableImageError", reason: "corrupt" });
    },
    TIMEOUT,
  );
});
