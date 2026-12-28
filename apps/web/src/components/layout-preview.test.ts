// layout-preview.test.ts: the shape a display's layout is previewed at in Settings: its reported screen, turned and
// narrowed as the display draws it, a fallback until it reports, and when the form shows the list instead.

import { describe, expect, it } from "vitest";
import { FALLBACK_SCREEN, MIN_PREVIEW_ROOM, displayFrame, showsEditor } from "./layout-preview";

describe("displayFrame", () => {
  // #1801: a 1080p display's rem is 1.5 times the app's, so its grid is 1280 of the app's pixels wide.
  it("DSP-2: previews at the display's own screen, narrowed by its larger rem", () => {
    expect(displayFrame({ width: 1920, height: 1080 }, "auto", "default")).toEqual({
      width: 1280,
      portrait: false,
      known: true,
    });
    expect(displayFrame({ width: 1920, height: 1080 }, "auto", "larger").width).toBe(1024);
  });

  it("DSP-2: stands in portrait as the screen or the orientation setting turns it", () => {
    expect(displayFrame({ width: 1080, height: 1920 }, "auto", "default")).toMatchObject({
      width: 720,
      portrait: true,
    });
    expect(displayFrame({ width: 1920, height: 1080 }, "portrait", "default")).toMatchObject({
      width: 720,
      portrait: true,
    });
    expect(displayFrame({ width: 1080, height: 1920 }, "landscape", "default")).toMatchObject({
      width: 1280,
      portrait: false,
    });
  });

  it("DSP-2: falls back to a 1080p screen until the display reports its own", () => {
    expect(displayFrame(null, "auto", "default")).toEqual({
      width: FALLBACK_SCREEN.width / 1.5,
      portrait: false,
      known: false,
    });
    expect(displayFrame(null, "portrait", "default").portrait).toBe(true);
  });
});

describe("showsEditor", () => {
  it("DASH-2: shows the editor for a grid with room, and the list for a portrait display or a phone", () => {
    const landscape = displayFrame(null, "auto", "default");
    expect(showsEditor(landscape, 800)).toBe(true);
    expect(showsEditor(landscape, MIN_PREVIEW_ROOM - 1)).toBe(false);
    expect(showsEditor(displayFrame(null, "portrait", "default"), 800)).toBe(false);
  });
});
