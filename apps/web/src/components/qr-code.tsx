// qr-code.tsx: a QR code drawn as inline SVG: displays can't navigate away, so a link becomes a code a phone scans.
// Encoded locally with uqr; nothing is fetched.
"use client";

import { encode } from "uqr";
import { cn } from "@/lib/utils";

/** The light margin round the code, in modules: the 4 the QR standard asks for. */
const QUIET_ZONE = 4;

export interface QrCodeProps {
  /** What the code carries: a URL or a `geo:` URI. */
  readonly value: string;
  /** The accessible name: what scanning it does. */
  readonly label: string;
  /** The rendered size in CSS pixels. */
  readonly size?: number;
  readonly className?: string;
}

/**
 * The code, always dark on white with the standard 4-module quiet zone: an inverted code (light on dark, as the dark
 * themes' text on surface gave) or a thin border is more than some scanners read.
 *
 * @param props - What it carries, its name, and its size.
 * @param props.value - What the code carries.
 * @param props.label - The accessible name.
 * @param props.size - The rendered size in CSS pixels.
 * @param props.className - Extra classes for the SVG.
 * @returns The code as an SVG image.
 */
export function QrCode({ value, label, size = 176, className }: QrCodeProps) {
  const { data, size: modules } = encode(value, { ecc: "M", border: QUIET_ZONE });
  // One path for every dark module keeps the SVG small even for a long URL.
  const path = data
    .flatMap((row, y) =>
      row.flatMap((dark, x) => (dark ? [`M${String(x)} ${String(y)}h1v1h-1z`] : [])),
    )
    .join("");
  return (
    <svg
      role="img"
      aria-label={label}
      viewBox={`0 0 ${String(modules)} ${String(modules)}`}
      width={size}
      height={size}
      // Fixed colours rather than the theme's, so the code reads the same in every theme.
      className={cn("rounded-event bg-white text-black", className)}
      shapeRendering="crispEdges"
    >
      <path d={path} fill="currentColor" />
    </svg>
  );
}
