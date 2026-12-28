// recent-merchants.test.ts: the device's recent merchants, which quick add's merchant field lists first.

import { describe, expect, it } from "vitest";
import { withRecent } from "./recent-merchants";

describe("withRecent", () => {
  it("BUD-9: puts the merchant used first, once, keeping eight", () => {
    expect(withRecent(["a", "b", "c"], "b")).toEqual(["b", "a", "c"]);
    expect(withRecent(["1", "2", "3", "4", "5", "6", "7", "8"], "9")).toEqual([
      "9",
      "1",
      "2",
      "3",
      "4",
      "5",
      "6",
      "7",
    ]);
  });
});
