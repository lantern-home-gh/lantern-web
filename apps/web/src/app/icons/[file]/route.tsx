// route.tsx: the app icons and favicon, drawn at request time so each environment gets its own colour and no binary
// images live in the repository: Lantern's mark in white, with its flame, on the environment's tile.

import { ImageResponse } from "next/og";
import { LanternMark } from "@/components/lantern-mark";
import { installIdentity } from "@/server/install";

export const dynamic = "force-dynamic";

/** Each icon file: its size, and whether it is maskable (full-bleed, glyph inside the 80% safe zone). */
const ICONS: Readonly<Record<string, { size: number; maskable: boolean }>> = {
  "icon-192.png": { size: 192, maskable: false },
  "icon-512.png": { size: 512, maskable: false },
  "maskable-512.png": { size: 512, maskable: true },
  "apple-touch-180.png": { size: 180, maskable: true },
  "favicon-32.png": { size: 32, maskable: false },
};

/**
 * Answers with one icon as a PNG.
 *
 * @param _request - Unused.
 * @param context - The route's params.
 * @param context.params - The file name.
 * @returns The image, or 404 for an unknown name.
 */
export async function GET(
  _request: Request,
  context: { params: Promise<{ file: string }> },
): Promise<Response> {
  const icon = ICONS[(await context.params).file];
  if (icon === undefined) return new Response("Not found.", { status: 404 });
  const { size, maskable } = icon;
  const { color, flame } = installIdentity();
  // The glyph's box; a maskable icon keeps it well inside the safe zone that platforms crop to. The favicon's glyph
  // fills more of its tile, and is the rounded mark, whose few large parts still read at 32 px.
  const small = size <= 32;
  const glyph = Math.round(size * (maskable ? 0.52 : small ? 0.75 : 0.64));
  return new ImageResponse(
    <div
      style={{
        width: size,
        height: size,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        background: color,
        borderRadius: maskable ? 0 : Math.round(size * (small ? 0.25 : 0.22)),
      }}
    >
      {/* White lantern; the tile shows through its window, so the flame sits on the environment's colour. */}
      <LanternMark
        variant={small ? "rounded" : "classic"}
        size={glyph}
        colors={{ body: "white", window: color, flame }}
      />
    </div>,
    { width: size, height: size, headers: { "Cache-Control": "public, max-age=86400" } },
  );
}
