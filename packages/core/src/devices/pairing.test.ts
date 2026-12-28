// pairing.test.ts: which user agents are the Google TV app's, and which only look like it.

import { describe, expect, it } from "vitest";
import { isTvApp } from "./pairing";

// What Android's web view sends on a Google TV, before the app adds its own name.
const WEB_VIEW =
  "Mozilla/5.0 (Linux; Android 14; Chromecast Build/UTTC.250917.004; wv) AppleWebKit/537.36 (KHTML, like Gecko) " +
  "Version/4.0 Chrome/143.0.7499.52 Safari/537.36";

describe("DSP-11: isTvApp", () => {
  it.each([`${WEB_VIEW} LanternDisplay/1.0`, `${WEB_VIEW} LanternDisplay/2.13.1-beta.2`])(
    "knows the app by the end of its user agent: %s",
    (userAgent) => {
      expect(isTvApp(userAgent)).toBe(true);
    },
  );

  // The first is any other web view on a TV, which pairs as every browser does. The rest are the name out of place.
  it.each([
    WEB_VIEW,
    `LanternDisplay/1.0 ${WEB_VIEW}`,
    `${WEB_VIEW} NotLanternDisplay/1.0`,
    `${WEB_VIEW} LanternDisplay`,
    `${WEB_VIEW} LanternDisplay/${"1".repeat(33)}`,
    "",
    null,
  ])("leaves any other alone: %s", (userAgent) => {
    expect(isTvApp(userAgent)).toBe(false);
  });
});
