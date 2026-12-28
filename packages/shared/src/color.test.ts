// color.test.ts: the colour arithmetic against known values: WCAG's black-on-white ratio, mixing, and overlaying.

import { describe, expect, it } from "vitest";
import { contrastRatio, hexToRgb, mix, overlay, rgbToHex } from "./color";

describe("color", () => {
  it("parses and formats hex", () => {
    expect(hexToRgb("#1F2328")).toEqual({ r: 31, g: 35, b: 40 });
    expect(rgbToHex({ r: 31, g: 35, b: 40 })).toBe("#1f2328");
    expect(() => hexToRgb("1F2328")).toThrow(RangeError);
    expect(() => hexToRgb("#fff")).toThrow(RangeError);
  });

  it("computes WCAG contrast: 21 for black on white, 1 for a colour on itself, in either order", () => {
    expect(contrastRatio("#000000", "#FFFFFF")).toBeCloseTo(21, 5);
    expect(contrastRatio("#FFFFFF", "#000000")).toBeCloseTo(21, 5);
    expect(contrastRatio("#0F766E", "#0F766E")).toBe(1);
    // A published reference pair: WCAG's own example of #777777 on white is just under 4.5.
    expect(contrastRatio("#777777", "#FFFFFF")).toBeCloseTo(4.48, 2);
  });

  it("mixes and overlays in sRGB", () => {
    expect(mix("#000000", "#FFFFFF", 0.5)).toBe("#808080");
    expect(mix("#000000", "#FFFFFF", 0)).toBe("#000000");
    expect(overlay("#FFFFFF", 0.25, "#000000")).toBe("#404040");
  });
});
