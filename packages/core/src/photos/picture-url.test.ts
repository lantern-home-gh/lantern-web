// picture-url.test.ts: a picture has an address only while it can be shown.

import { describe, expect, it } from "vitest";
import { pictureUrl } from "./picture-url";

const thumbKey = "0190f3a0-1234-7abc-8def-0123456789ab.thumb.webp";

describe("pictureUrl", () => {
  it("gives a ready picture's address, and none without a picture or for one that isn't ready", () => {
    expect(pictureUrl({ thumbKey, status: "ready" })).toBe(`/api/v1/media/${thumbKey}`);
    expect(pictureUrl({ thumbKey, status: "failed" })).toBeNull();
    expect(pictureUrl(null)).toBeNull();
  });
});
