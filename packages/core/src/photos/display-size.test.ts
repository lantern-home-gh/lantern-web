// display-size.test.ts: the display rendition's size for a set of reported screens.

import { describe, expect, it } from "vitest";
import { renditionSizeFor } from "./display-size";

describe("renditionSizeFor", () => {
  it.each([
    ["no display", [], 1920],
    ["displays that haven't reported", [{ screenWidth: null, screenHeight: null }], 1920],
    ["a screen smaller than the floor", [{ screenWidth: 1280, screenHeight: 800 }], 1920],
    ["a 1440p screen", [{ screenWidth: 2560, screenHeight: 1440 }], 2560],
    ["a portrait screen, by its height", [{ screenWidth: 1080, screenHeight: 1920 }], 1920],
    ["an 8K screen, at the ceiling", [{ screenWidth: 7680, screenHeight: 4320 }], 3840],
    [
      "the largest of several",
      [
        { screenWidth: 1920, screenHeight: 1080 },
        { screenWidth: 1600, screenHeight: 2560 },
        { screenWidth: 2560, screenHeight: 1440 },
      ],
      2560,
    ],
  ])("PHO-2: for %s", (_name, screens, size) => {
    expect(renditionSizeFor(screens)).toBe(size);
  });
});
