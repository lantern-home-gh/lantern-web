// sniff.ts: what a file really is, from its first bytes, never from the Content-Type a server claims or the name it
// came with: only the raster formats Lantern re-encodes get through. SVG, HTML, XML, text, and TIFF never do.

// HEIC is let through only for library photos (`sniffPhoto`), which decode it with libheif-js; a recipe page's image
// is never HEIC on the web, and sharp can't decode it, so recipe imports keep refusing it (`sniffImage`).

/** The formats a recipe's photo may arrive in, all of which sharp decodes. */
export type ImageType = "jpeg" | "png" | "gif" | "webp" | "avif";

/** The formats a library photo may arrive in: those, and HEIC from phones. */
export type PhotoType = ImageType | "heic";

/** The brands that mark an ISO base media file's image as HEVC-coded: HEIC and its variants. */
const HEVC_BRANDS = ["heic", "heix", "hevc", "hevx", "heim", "heis"];

/**
 * Whether bytes start with an ASCII signature at an offset.
 *
 * @param bytes - The file.
 * @param offset - Where the signature starts.
 * @param text - The signature.
 * @returns True when it is there.
 */
function hasAscii(bytes: Uint8Array, offset: number, text: string): boolean {
  if (bytes.length < offset + text.length) return false;
  for (let index = 0; index < text.length; index += 1) {
    if (bytes[offset + index] !== text.charCodeAt(index)) return false;
  }
  return true;
}

/**
 * The brands of an ISO base media file (the container AVIF and HEIC share), from its `ftyp` box.
 *
 * @param bytes - The file, `ftyp` at offset 4.
 * @returns The major brand, and the compatible ones.
 */
function brandsOf(bytes: Uint8Array): {
  readonly major: string;
  readonly compatible: readonly string[];
} {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const boxSize = Math.min(view.getUint32(0), bytes.length, 64);
  const brands: string[] = [];
  for (let offset = 8; offset + 4 <= boxSize; offset += 4) {
    if (offset === 12) continue; // the minor version, not a brand
    brands.push(String.fromCharCode(...bytes.subarray(offset, offset + 4)));
  }
  const [major = "", ...compatible] = brands;
  return { major, compatible };
}

/**
 * Whether an ISO base media file is AVIF: its major brand is `avif` or `avis`, or it is the generic `mif1`/`msf1`
 * listing `avif` and no HEVC brand among its compatible brands.
 *
 * @param bytes - The file, `ftyp` at offset 4.
 * @returns True for AVIF.
 */
function isAvif(bytes: Uint8Array): boolean {
  const { major, compatible } = brandsOf(bytes);
  if (major === "avif" || major === "avis") return true;
  return (
    (major === "mif1" || major === "msf1") &&
    compatible.includes("avif") &&
    !compatible.some((brand) => HEVC_BRANDS.includes(brand))
  );
}

/**
 * Whether an ISO base media file is HEIC: an HEVC major brand, or the generic `mif1`/`msf1` listing one.
 *
 * @param bytes - The file, `ftyp` at offset 4.
 * @returns True for HEIC.
 */
function isHeic(bytes: Uint8Array): boolean {
  const { major, compatible } = brandsOf(bytes);
  if (HEVC_BRANDS.includes(major)) return true;
  return (
    (major === "mif1" || major === "msf1") &&
    compatible.some((brand) => HEVC_BRANDS.includes(brand))
  );
}

/**
 * A file's image type, by its magic bytes.
 *
 * @param bytes - The file's first bytes (64 are enough).
 * @returns The type, or null for anything Lantern doesn't decode.
 */
export function sniffImage(bytes: Uint8Array): ImageType | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "jpeg";
  }
  if (hasAscii(bytes, 0, "\x89PNG\r\n\x1a\n")) return "png";
  if (hasAscii(bytes, 0, "GIF87a") || hasAscii(bytes, 0, "GIF89a")) return "gif";
  if (hasAscii(bytes, 0, "RIFF") && hasAscii(bytes, 8, "WEBP")) return "webp";
  if (bytes.length >= 16 && hasAscii(bytes, 4, "ftyp") && isAvif(bytes)) return "avif";
  return null;
}

/**
 * A library photo's type, by its magic bytes: what {@link sniffImage} lets through, or HEIC.
 *
 * @param bytes - The file's first bytes (64 are enough).
 * @returns The type, or null for anything Lantern doesn't decode.
 */
export function sniffPhoto(bytes: Uint8Array): PhotoType | null {
  const type = sniffImage(bytes);
  if (type !== null) return type;
  return bytes.length >= 16 && hasAscii(bytes, 4, "ftyp") && isHeic(bytes) ? "heic" : null;
}
