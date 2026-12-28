// color.ts: the little colour arithmetic the design tokens need: hex parsing, WCAG contrast, and mixing, so dark-theme
// member colours are derived rather than hand-picked, and the contrast tests check real numbers (SPEC Section 8.12).

/** A colour as red, green, and blue in 0–255. */
export interface Rgb {
  readonly r: number;
  readonly g: number;
  readonly b: number;
}

/**
 * Parses `#RRGGBB`.
 *
 * @param hex - Six hex digits with a leading `#`, any case.
 * @returns The channels.
 * @throws {RangeError} For anything else; tokens are written by hand, so a typo should fail loudly.
 */
export function hexToRgb(hex: string): Rgb {
  const match = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  if (match === null) throw new RangeError(`Not a #RRGGBB colour: ${hex}`);
  const [, r = "0", g = "0", b = "0"] = match;
  return { r: parseInt(r, 16), g: parseInt(g, 16), b: parseInt(b, 16) };
}

/**
 * Formats channels as `#RRGGBB`.
 *
 * @param rgb - The channels; fractions are rounded.
 * @returns Lowercase hex.
 */
export function rgbToHex(rgb: Rgb): string {
  const { r, g, b } = rgb;
  const channel = (value: number): string =>
    Math.round(Math.min(255, Math.max(0, value)))
      .toString(16)
      .padStart(2, "0");
  return `#${channel(r)}${channel(g)}${channel(b)}`;
}

/**
 * Relative luminance as WCAG 2.2 defines it (sRGB, linearised).
 *
 * @param rgb - The colour.
 * @returns 0 for black to 1 for white.
 */
export function luminance(rgb: Rgb): number {
  const { r, g, b } = rgb;
  const linear = (value: number): number => {
    const c = value / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
}

/**
 * WCAG contrast ratio between two colours, in either order.
 *
 * @param a - One colour, as hex.
 * @param b - The other, as hex.
 * @returns 1 (identical) to 21 (black on white). AA needs 4.5 for text and 3 for large text.
 */
export function contrastRatio(a: string, b: string): number {
  const la = luminance(hexToRgb(a));
  const lb = luminance(hexToRgb(b));
  const [light, dark] = la > lb ? [la, lb] : [lb, la];
  return (light + 0.05) / (dark + 0.05);
}

/**
 * Mixes two colours in sRGB.
 *
 * @param from - The colour at `amount` 0, as hex.
 * @param to - The colour at `amount` 1, as hex.
 * @param amount - How far towards `to`, 0 to 1.
 * @returns The mix, as hex.
 */
export function mix(from: string, to: string, amount: number): string {
  const a = hexToRgb(from);
  const b = hexToRgb(to);
  return rgbToHex({
    r: a.r + (b.r - a.r) * amount,
    g: a.g + (b.g - a.g) * amount,
    b: a.b + (b.b - a.b) * amount,
  });
}

/**
 * Lays a colour at some opacity over an opaque backdrop, as a browser would composite them.
 *
 * @param color - The colour on top, as hex.
 * @param opacity - Its alpha, 0 to 1.
 * @param backdrop - The opaque colour underneath, as hex.
 * @returns The resulting opaque colour, as hex.
 */
export function overlay(color: string, opacity: number, backdrop: string): string {
  return mix(backdrop, color, opacity);
}
