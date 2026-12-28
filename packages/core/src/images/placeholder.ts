// placeholder.ts: generated pictures for the demo household: a soft two-colour gradient as a PNG, made from a seed with
// nothing but node:zlib, so the demo has recipe photos without an image library or files in the repo.

import { crc32, deflateSync } from "node:zlib";

const SIGNATURE = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/**
 * A PNG chunk: length, type, data, and the CRC-32 of type and data.
 *
 * @param type - The four-letter type.
 * @param data - The data.
 * @returns The chunk's bytes.
 */
function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  out.set(new TextEncoder().encode(type), 4);
  out.set(data, 8);
  view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}

/**
 * Two colours from a seed: the same seed always gives the same picture.
 *
 * @param seed - Any text, such as a recipe's title.
 * @returns The start and end colours, as RGB.
 */
function colours(seed: string): [readonly number[], readonly number[]] {
  const hash = crc32(seed);
  const hue = (hash % 360) / 360;
  // Soft, warm-leaning colours: high lightness, moderate saturation, two hues 40° apart.
  const rgb = (h: number, light: number) => {
    const channel = (offset: number) => {
      const k = (offset + h * 12) % 12;
      return Math.round(
        255 * (light - 0.35 * Math.min(light, 1 - light) * Math.max(-1, Math.min(k - 3, 9 - k, 1))),
      );
    };
    return [channel(0), channel(8), channel(4)];
  };
  return [rgb(hue, 0.72), rgb((hue + 40 / 360) % 1, 0.6)];
}

/**
 * A placeholder picture: a diagonal gradient between two colours chosen by the seed.
 *
 * @param seed - Chooses the colours.
 * @param width - Pixels, 1 to 4,096.
 * @param height - Pixels, 1 to 4,096.
 * @returns The PNG file's bytes (8-bit RGB, no interlace).
 * @throws RangeError for a size out of range.
 */
export function placeholderPng(seed: string, width: number, height: number): Uint8Array {
  if (
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width < 1 ||
    height < 1 ||
    width > 4096 ||
    height > 4096
  ) {
    throw new RangeError("A placeholder is 1 to 4,096 pixels each way.");
  }
  const [from, to] = colours(seed);
  const stride = 1 + width * 3;
  const pixels = new Uint8Array(stride * height);
  for (let y = 0; y < height; y += 1) {
    // Each row starts with its filter type: 0, none.
    for (let x = 0; x < width; x += 1) {
      const t = width + height === 2 ? 0 : (x + y) / (width + height - 2);
      for (let c = 0; c < 3; c += 1) {
        pixels[y * stride + 1 + x * 3 + c] = Math.round(
          (from[c] ?? 0) + ((to[c] ?? 0) - (from[c] ?? 0)) * t,
        );
      }
    }
  }
  const header = new Uint8Array(13);
  const view = new DataView(header.buffer);
  view.setUint32(0, width);
  view.setUint32(4, height);
  header.set([8, 2, 0, 0, 0], 8);
  const parts = [
    SIGNATURE,
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(pixels)),
    chunk("IEND", new Uint8Array(0)),
  ];
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}
