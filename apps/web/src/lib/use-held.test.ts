// use-held.test.ts: how long a button's spinner stays once its wait is over.

import { describe, expect, it } from "vitest";
import { holdLeft } from "./use-held";

describe("holdLeft", () => {
  // A server on the same network answers in a few frames, and the spinner would only flicker (#2089).
  it("keeps a wait over at once on for the rest of the least time", () => {
    expect(holdLeft(1000, 1040, 500)).toBe(460);
  });

  it("lets a longer wait go as it ends", () => {
    expect(holdLeft(1000, 1500, 500)).toBe(0);
    expect(holdLeft(1000, 9000, 500)).toBe(0);
  });
});
