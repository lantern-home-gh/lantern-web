// bottom-bar-choice.test.ts: reading this device's kept choice of the bottom bar's tabs back from its text.

import { describe, expect, it } from "vitest";
import { barChoiceFrom } from "./bottom-bar-choice";

describe("barChoiceFrom", () => {
  it("reads the four screens kept", () => {
    expect(barChoiceFrom('["meals","home","todos","photos"]')).toEqual([
      "meals",
      "home",
      "todos",
      "photos",
    ]);
  });

  // A device that never chose, or text another version or a damaged store left, shows the usual bar, never throws.
  it("reads nothing kept, or text that isn't a choice, as the default", () => {
    expect(barChoiceFrom(null)).toBeNull();
    expect(barChoiceFrom("not json")).toBeNull();
    expect(barChoiceFrom('{"tabs":["home"]}')).toBeNull();
  });
});
