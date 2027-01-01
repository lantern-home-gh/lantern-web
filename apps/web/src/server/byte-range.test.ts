// byte-range.test.ts: the Range header's three forms, and headers that are ignored so the whole file is sent.

import { describe, expect, it } from "vitest";
import { parseByteRange } from "./byte-range";

describe("parseByteRange", () => {
  it("PHO-7: reads a range, an open-ended range, and the last bytes", () => {
    // Safari's first request, for the first two bytes.
    expect(parseByteRange("bytes=0-1")).toEqual({ start: 0, end: 1 });
    expect(parseByteRange("bytes=90-")).toEqual({ start: 90, end: null });
    expect(parseByteRange("bytes=-5")).toEqual({ last: 5 });
    expect(parseByteRange("bytes=-0")).toEqual({ last: 0 });
  });

  it("PHO-7: ignores no header, one that doesn't parse, another unit, and several ranges", () => {
    for (const header of [
      null,
      "",
      "bytes=",
      "bytes=-",
      "bytes=9-0",
      "bytes=a-b",
      "items=0-9",
      "bytes=0-9,20-29",
    ]) {
      expect(parseByteRange(header)).toBeNull();
    }
  });
});
