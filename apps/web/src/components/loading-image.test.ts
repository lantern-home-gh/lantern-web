// loading-image.test.ts: every image the app draws goes through LoadingImage, so none shows a blank box or a broken
// picture while it loads on a slow connection; and the images that don't still report a failure.

import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

const SRC = join(import.meta.dirname, "..");

/** Files that draw an image themselves, each with why. */
const OWN_IMAGES: Readonly<Record<string, string>> = {
  "components/loading-image.tsx": "the composition itself",
  "components/photos/photo-slideshow.tsx":
    "the slideshow, which shows each photo only once it has loaded and crossfades to it",
  "app/app/screens/budget/receipt.tsx": "a receipt's blob, already in memory once it shows",
};

/**
 * Every component file under a folder, relative to `src`, tests left out.
 *
 * @param dir - Where to look.
 * @returns The files' paths.
 */
function tsxFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return tsxFiles(path);
    return name.endsWith(".tsx") && !name.endsWith(".test.tsx") ? [relative(SRC, path)] : [];
  });
}

/**
 * A file's code without its comment lines, whose prose may name an <img>.
 *
 * @param source - The file.
 * @returns Its lines that aren't comments.
 */
function code(source: string): string {
  return source
    .split("\n")
    .filter((line) => !/^\s*(\/\/|\*|\/\*|\{\/\*)/.test(line))
    .join("\n");
}

describe("images", () => {
  // #1956: on a slow phone connection, images showed as a dead link until they loaded.
  it("draws every image through LoadingImage", () => {
    const offenders = [...tsxFiles(join(SRC, "app")), ...tsxFiles(join(SRC, "components"))]
      .filter((file) => !(file in OWN_IMAGES))
      .filter((file) => {
        const source = code(readFileSync(join(SRC, file), "utf8"));
        return source.includes('from "next/image"') || /<img[\s>]/.test(source);
      });
    expect(offenders).toEqual([]);
  });

  // #2056: the slideshow swallowed its failed photos, so Home's blank photo card never reached the error reports.
  it("TEL-2: reports the slideshow's failed photos and clips, which LoadingImage never sees", () => {
    const source = code(readFileSync(join(SRC, "components/photos/photo-slideshow.tsx"), "utf8"));
    expect(source.match(/reportImageFailure\(/g)).toHaveLength(2);
  });

  // An avatar that fails shows the member's buddy, emoji, or initial, so nobody would know it had.
  it("TEL-2: reports a failed avatar, which asks again as other images do", () => {
    const source = code(readFileSync(join(SRC, "components/member-avatar.tsx"), "utf8"));
    expect(source).toContain("reportImageFailure(src)");
    expect(source).toContain("useImageRetry(failed");
  });
});
