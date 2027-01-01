// range.test.ts: a range as it falls within a file's size: cut to the end, counted from it, or wholly past it.

import { describe, expect, it } from "vitest";
import { rangeWithin } from "./range";

describe("rangeWithin", () => {
  it("PHO-7: cuts a range to the end, and gives all of a short file for more last bytes than it has", () => {
    expect(rangeWithin({ start: 0, end: 9 }, 100)).toEqual({ start: 0, end: 9 });
    expect(rangeWithin({ start: 90, end: null }, 100)).toEqual({ start: 90, end: 99 });
    expect(rangeWithin({ start: 50, end: 500 }, 100)).toEqual({ start: 50, end: 99 });
    expect(rangeWithin({ start: 99, end: 99 }, 100)).toEqual({ start: 99, end: 99 });
    expect(rangeWithin({ last: 5 }, 100)).toEqual({ start: 95, end: 99 });
    expect(rangeWithin({ last: 500 }, 100)).toEqual({ start: 0, end: 99 });
  });

  it("PHO-7: refuses a range wholly past the end, and any of an empty file", () => {
    expect(rangeWithin({ start: 100, end: null }, 100)).toBe("unsatisfiable");
    expect(rangeWithin({ start: 200, end: 300 }, 100)).toBe("unsatisfiable");
    expect(rangeWithin({ last: 0 }, 100)).toBe("unsatisfiable");
    expect(rangeWithin({ last: 5 }, 0)).toBe("unsatisfiable");
    expect(rangeWithin({ start: 0, end: null }, 0)).toBe("unsatisfiable");
  });
});
