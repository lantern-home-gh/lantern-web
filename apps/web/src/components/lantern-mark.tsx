// lantern-mark.tsx: Lantern's mark (docs/decisions/337-brand.md): the classic lantern, teal with an amber flame in a
// warm window, and a rounded one that still reads at favicon sizes.

// Plain SVG, so pages, screens, and the icon route (next/og draws SVG) share one drawing.

import type { ReactElement } from "react";

/** The mark's three colours: its body, the window around the flame, and the flame. */
export interface LanternMarkColors {
  readonly body: string;
  readonly window: string;
  readonly flame: string;
}

/** The brand's own colours, from the design tokens' `--lantern-*`, so the mark follows the light and dark themes. */
export const LANTERN_COLORS: LanternMarkColors = {
  body: "var(--lantern)",
  window: "var(--lantern-window)",
  flame: "var(--lantern-flame)",
};

export interface LanternMarkProps {
  /** The classic lantern (the default), or the rounded one for 32 px and smaller. */
  readonly variant?: "classic" | "rounded";
  /** Width and height in px. */
  readonly size: number;
  /** Colours other than the brand's, such as white on an icon's tile. */
  readonly colors?: LanternMarkColors;
  /** Names the mark for screen readers; without it the mark is decoration, as beside a wordmark. */
  readonly label?: string;
  readonly className?: string;
}

/**
 * The parts of a mark on a 64-unit grid. An array of keyed elements rather than a fragment, which next/og's renderer
 * may not unwrap. Each part carries `data-part` (ring, cap, body, window, flame, base), so a page can animate one: the
 * public site's flame flickers.
 *
 * @param variant - Which mark.
 * @param colors - Its colours.
 * @returns The SVG elements.
 */
function parts(variant: "classic" | "rounded", colors: LanternMarkColors): ReactElement[] {
  if (variant === "rounded") {
    return [
      <path
        key="ring"
        data-part="ring"
        d="M26.5 12a5.5 5.5 0 0 1 11 0"
        fill="none"
        stroke={colors.body}
        strokeWidth="3.5"
        strokeLinecap="round"
      />,
      <rect
        key="body"
        data-part="body"
        x="16"
        y="14"
        width="32"
        height="44"
        rx="14"
        fill={colors.body}
      />,
      <circle key="window" data-part="window" cx="32" cy="37" r="11" fill={colors.window} />,
      <path
        key="flame"
        data-part="flame"
        d="M32 29.5c3 3.9 4.8 6.8 4.8 9.6a4.8 4.8 0 0 1-9.6 0c0-2.8 1.8-5.7 4.8-9.6z"
        fill={colors.flame}
      />,
    ];
  }
  return [
    <path
      key="ring"
      data-part="ring"
      d="M26.5 11a5.5 5.5 0 0 1 11 0"
      fill="none"
      stroke={colors.body}
      strokeWidth="3.5"
      strokeLinecap="round"
    />,
    <rect
      key="cap"
      data-part="cap"
      x="19"
      y="12"
      width="26"
      height="6"
      rx="3"
      fill={colors.body}
    />,
    <path
      key="body"
      data-part="body"
      d="M18 21h28v24a9 9 0 0 1-9 9H27a9 9 0 0 1-9-9z"
      fill={colors.body}
    />,
    <rect
      key="window"
      data-part="window"
      x="23"
      y="25"
      width="18"
      height="24"
      rx="6"
      fill={colors.window}
    />,
    <path
      key="flame"
      data-part="flame"
      d="M32 29c3.2 4.2 5.2 7.4 5.2 10.4a5.2 5.2 0 0 1-10.4 0c0-3 2-6.2 5.2-10.4z"
      fill={colors.flame}
    />,
    <rect
      key="base"
      data-part="base"
      x="21"
      y="55"
      width="22"
      height="4.5"
      rx="2.25"
      fill={colors.body}
    />,
  ];
}

/** Lantern's mark as an SVG of the given size. */
export function LanternMark({
  variant = "classic",
  size,
  colors = LANTERN_COLORS,
  label,
  className,
}: LanternMarkProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      className={className}
      {...(label === undefined ? { "aria-hidden": true } : { role: "img", "aria-label": label })}
    >
      {parts(variant, colors)}
    </svg>
  );
}
