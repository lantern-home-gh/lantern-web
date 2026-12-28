// layout-preview.ts: the shape a Home layout is previewed at in Settings: a display's own screen, as it reported it,
// or a wide app's Home for the household's, so a layout is made for the screen it shows on.

// DASH-2, DSP-2 (#1801, docs/decisions/1797-dashboard-layout.md).

import type { FontScale, Orientation } from "@app/shared";

/** The width the household's layout is previewed at, in the app's CSS pixels: Home beside a wide screen's sidebar. */
export const HOUSEHOLD_PREVIEW_WIDTH = 1152;

/** The screen a display is previewed at until it reports its own: a 1080p screen, landscape. */
export const FALLBACK_SCREEN = { width: 1920, height: 1080 } as const;

/** A display's rem over the app's: its surface scale (globals.css, DSP-6). */
const DISPLAY_SURFACE_SCALE = 1.5;

/** A display's text sizes, as globals.css applies them on top of its surface scale. */
const FONT_SCALE_FACTORS: Readonly<Record<FontScale, number>> = {
  default: 1,
  large: 1.125,
  larger: 1.25,
};

/** The preview's shape. */
export interface PreviewFrame {
  /** How wide the grid lays out, in the app's CSS pixels, before it's zoomed to fit the form. */
  readonly width: number;
  /** Whether the display stands in portrait, where it stacks its cards rather than drawing the grid. */
  readonly portrait: boolean;
  /** Whether the shape is the display's own, rather than the fallback's. */
  readonly known: boolean;
}

/**
 * The shape a display's layout is previewed at: the screen it reported (device pixels, taken at a pixel ratio of one,
 * as a kiosk's screen is), or a 1080p one until it reports, turned as its orientation setting turns it (`auto` follows
 * the screen), and narrowed by the display's larger rem, so the grid's 5rem rows and its columns stand as they will
 * there.
 *
 * @param screen - The screen the display reported, or null.
 * @param orientation - Its orientation setting.
 * @param fontScale - Its text size.
 * @returns The preview's width in the app's CSS pixels, whether it stands in portrait, and whether that's its own.
 */
export function displayFrame(
  screen: { readonly width: number; readonly height: number } | null,
  orientation: Orientation,
  fontScale: FontScale,
): PreviewFrame {
  const size = screen ?? FALLBACK_SCREEN;
  const long = Math.max(size.width, size.height);
  const short = Math.min(size.width, size.height);
  const portrait =
    orientation === "portrait" || (orientation === "auto" && size.height > size.width);
  const across = portrait ? short : long;
  return {
    width: Math.round(across / (DISPLAY_SURFACE_SCALE * FONT_SCALE_FACTORS[fontScale])),
    portrait,
    known: screen !== null,
  };
}

/** The narrowest the form's room for the preview may be, in CSS pixels, before it shows the list instead. */
export const MIN_PREVIEW_ROOM = 480;

/**
 * Whether the form shows the grid's editor: the layout draws a grid where it shows (not a display in portrait, which
 * stacks), and the form has room for a preview its handles can be used in (not a phone, which keeps the list).
 *
 * @param frame - The preview's shape.
 * @param room - The form's width for it, in CSS pixels.
 * @returns True for the editor, false for the list.
 */
export function showsEditor(frame: PreviewFrame, room: number): boolean {
  return !frame.portrait && room >= MIN_PREVIEW_ROOM;
}
