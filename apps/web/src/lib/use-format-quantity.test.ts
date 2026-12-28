// use-format-quantity.test.ts: every unit Lantern understands has a name in the messages, so no quantity is shown with
// a raw code, and none is named that the table doesn't know.

import { UNIT_CODES } from "@app/shared";
import { describe, expect, it } from "vitest";
import messages from "../../messages/en.json";

describe("unit names", () => {
  it("MEAL-3: cover exactly the unit table", () => {
    expect(Object.keys(messages.units).sort()).toEqual([...UNIT_CODES].sort());
  });
});
