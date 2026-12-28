// byte-range.test.ts: the Range header's three forms against a file's size, ranges past the end, and headers that are
// ignored so the whole file is sent.

import { describe, expect, it } from "vitest";
import { parseByteRange } from "./byte-range";

describe("parseByteRange", () => {
  it("PHO-7: reads a range, an open-ended range, and the last bytes", () => {
    expect(parseByteRange("bytes=0-9", 100)).toEqual({ start: 0, end: 9 });
    expect(parseByteRange("bytes=90-", 100)).toEqual({ start: 90, end: 99 });
    expect(parseByteRange("bytes=-5", 100)).toEqual({ start: 95, end: 99 });
    // Safari's first request, for the first two bytes.
    expect(parseByteRange("bytes=0-1", 100)).toEqual({ start: 0, end: 1 });
  });

  it("PHO-7: cuts a range to the file's end, and sends a short file whole for more last bytes than it has", () => {
    expect(parseByteRange("bytes=50-500", 100)).toEqual({ start: 50, end: 99 });
    expect(parseByteRange("bytes=-500", 100)).toEqual({ start: 0, end: 99 });
    expect(parseByteRange("bytes=99-99", 100)).toEqual({ start: 99, end: 99 });
  });

  it("PHO-7: refuses a range wholly past the end, and none of an empty file", () => {
    expect(parseByteRange("bytes=100-", 100)).toBe("unsatisfiable");
    expect(parseByteRange("bytes=200-300", 100)).toBe("unsatisfiable");
    expect(parseByteRange("bytes=-0", 100)).toBe("unsatisfiable");
    expect(parseByteRange("bytes=-5", 0)).toBe("unsatisfiable");
    expect(parseByteRange("bytes=0-", 0)).toBe("unsatisfiable");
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
      expect(parseByteRange(header, 100)).toBeNull();
    }
  });
});
