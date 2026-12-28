// families.test.ts: browsers and systems read from real User-Agents into their families.

import { describe, expect, it } from "vitest";
import { browserFamily, osFamily } from "./families";

const AGENTS = {
  iphoneSafari:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1",
  androidChrome:
    "Mozilla/5.0 (Linux; Android 14; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36",
  windowsEdge:
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0",
  macFirefox: "Mozilla/5.0 (Macintosh; Intel Mac OS X 14.7; rv:132.0) Gecko/20100101 Firefox/132.0",
  samsung:
    "Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/26.0 Chrome/122.0.0.0 Mobile Safari/537.36",
  chromebook:
    "Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  linuxChromium:
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
};

describe("browserFamily and osFamily", () => {
  it("TEL-2: reads each browser's family, the narrower names first", () => {
    expect(browserFamily(AGENTS.iphoneSafari)).toBe("safari");
    expect(browserFamily(AGENTS.androidChrome)).toBe("chrome");
    expect(browserFamily(AGENTS.windowsEdge)).toBe("edge");
    expect(browserFamily(AGENTS.macFirefox)).toBe("firefox");
    expect(browserFamily(AGENTS.samsung)).toBe("samsung");
    expect(browserFamily("curl/8.0")).toBe("other");
  });

  it("TEL-2: reads each system's family", () => {
    expect(osFamily(AGENTS.iphoneSafari)).toBe("ios");
    expect(osFamily(AGENTS.androidChrome)).toBe("android");
    expect(osFamily(AGENTS.windowsEdge)).toBe("windows");
    expect(osFamily(AGENTS.macFirefox)).toBe("macos");
    expect(osFamily(AGENTS.chromebook)).toBe("chromeos");
    expect(osFamily(AGENTS.linuxChromium)).toBe("linux");
    expect(osFamily("curl/8.0")).toBe("other");
  });
});
