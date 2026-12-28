// photo-fit.test.ts: when the screensaver fills the screen with a photo and when it shows the photo whole.

import { describe, expect, it } from "vitest";
import { photoFit } from "./photo-fit";

const landscapeScreen = { width: 1920, height: 1080 };
const portraitScreen = { width: 1080, height: 1920 };

describe("photoFit (PHO-3, #809)", () => {
  it("fills the screen with a photo of about its shape", () => {
    expect(photoFit({ width: 4000, height: 3000 }, landscapeScreen)).toBe("cover");
    expect(photoFit({ width: 6000, height: 4000 }, landscapeScreen)).toBe("cover");
    expect(photoFit({ width: 3000, height: 4000 }, portraitScreen)).toBe("cover");
    expect(photoFit({ width: 1920, height: 1080 }, landscapeScreen)).toBe("cover");
  });

  // Filling the screen, a landscape photo on a portrait display kept only its middle 42%.
  it("shows a landscape photo whole on a portrait screen", () => {
    expect(photoFit({ width: 4000, height: 3000 }, portraitScreen)).toBe("contain");
    expect(photoFit({ width: 6000, height: 4000 }, portraitScreen)).toBe("contain");
  });

  it("shows a portrait photo or a panorama whole on a landscape screen", () => {
    expect(photoFit({ width: 3000, height: 4000 }, landscapeScreen)).toBe("contain");
    expect(photoFit({ width: 9000, height: 3000 }, landscapeScreen)).toBe("contain");
  });

  it("fills the frame when a size is missing, as before", () => {
    expect(photoFit({ width: 0, height: 0 }, portraitScreen)).toBe("cover");
    expect(photoFit({ width: 4000, height: 3000 }, { width: 0, height: 0 })).toBe("cover");
  });
});
