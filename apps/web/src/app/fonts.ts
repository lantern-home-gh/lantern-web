// fonts.ts: Figtree, Lantern's typeface (docs/decisions/214-canvas-look.md), bundled from src/app/fonts/ (SIL OFL;
// LICENSE-Figtree.txt there) through next/font/local, so no font is ever fetched from a CDN (SPEC Section 15).

import localFont from "next/font/local";

/**
 * Figtree as a variable font, weights 300 to 900, in the Latin and Latin Extended subsets. Both files share one
 * family; next/font can't attach a unicode-range per file, so a page loads both (about 30 KB, cached after that).
 * Exposed as the `--font-figtree` variable, which globals.css maps to Tailwind's `font-sans`.
 */
export const figtree = localFont({
  src: [
    { path: "./fonts/figtree-latin-wght-normal.woff2", weight: "300 900", style: "normal" },
    { path: "./fonts/figtree-latin-ext-wght-normal.woff2", weight: "300 900", style: "normal" },
  ],
  variable: "--font-figtree",
  display: "swap",
});
