// snowfall.tsx: snow drifting down over the screen, winter's holiday effect: flakes drawn with CSS in the design
// tokens, decorative and never in the way of a tap.
"use client";

import type { CSSProperties } from "react";
import { FixedLayer } from "@/components/fixed-layer";
import { cn } from "@/lib/utils";

/**
 * Where a flake falls and how: a fixed spread rather than a random one, as the celebrations' particles are, so the snow
 * looks the same every time and renders the same on the server and in the browser.
 *
 * Larger flakes fall faster, as nearer ones seem to, which gives the snow some depth. Each starts part way through its
 * fall (a negative delay), so the screen opens already snowing rather than with every flake at the top.
 *
 * @param index - The flake.
 * @returns Its custom properties: its place across, size, speed, delay, sway, and opacity.
 */
function flake(index: number): CSSProperties {
  // 61 shares no factor with 100, so the first hundred flakes each take a different place across.
  const left = (index * 61) % 100;
  const size = 3 + ((index * 7) % 5);
  const duration = 20 - size * 1.5 + ((index * 13) % 4);
  const delay = -((index * 29) % 100) / 100;
  return {
    "--left": `${String(left)}%`,
    "--size": `${String(size)}px`,
    "--duration": `${duration.toFixed(1)}s`,
    "--delay": `${(delay * duration).toFixed(1)}s`,
    "--sway": `${String((((index * 17) % 5) - 2) * 12)}px`,
    "--opacity": (0.55 + ((index * 11) % 5) * 0.1).toFixed(2),
  } as CSSProperties;
}

/**
 * Snow over the whole screen, or over its container when `contained` (the gallery's sample, which must be `relative`).
 * It takes no pointer events, so everything under it keeps working, and it's hidden from assistive technology. The
 * caller decides whether it shows at all: through `HolidayAmbience`, while a holiday mode names winter, and so never
 * under reduced motion (`useHolidayMode`).
 *
 * Over the screen it renders through {@link FixedLayer}, so in the app a pull to refresh doesn't carry it down with the
 * content. Its keyframes are `snow-fall` in `globals.css`.
 *
 * @param props - How much snow, and where.
 * @param props.flakes - How many flakes fall.
 * @param props.contained - Falls within its container instead of over the screen.
 * @returns The snow.
 */
export function Snowfall({
  flakes,
  contained = false,
}: {
  readonly flakes: number;
  readonly contained?: boolean;
}) {
  const snow = (
    <div
      aria-hidden
      data-snowfall
      // z-40: under dialogs and the screensaver (z-50), the display's keyboard (z-[60]), and night mode (z-[70]).
      className={cn(
        "snowfall pointer-events-none inset-0 overflow-hidden",
        contained ? "absolute" : "fixed z-40",
      )}
    >
      {Array.from({ length: flakes }, (_, index) => (
        <span key={index} className="snowflake" style={flake(index)} />
      ))}
    </div>
  );
  return contained ? snow : <FixedLayer>{snow}</FixedLayer>;
}
