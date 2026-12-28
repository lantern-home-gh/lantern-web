// visible-members.test.ts: a display's chosen members, where a deactivated member's leftover id once made a partial
// choice save as everyone.

import { describe, expect, it } from "vitest";
import { seedVisible, visibleToSave } from "./visible-members";

const active = ["alex", "sam", "maya"];

describe("seedVisible", () => {
  it("DSP-2: starts with everyone active when the display shows everyone", () => {
    expect(seedVisible(null, active)).toEqual(active);
  });

  it("DSP-2: drops a member who is no longer active", () => {
    expect(seedVisible(["alex", "leo"], active)).toEqual(["alex"]);
  });
});

describe("visibleToSave", () => {
  it("DSP-2: saves everyone as null, members added later included", () => {
    expect(visibleToSave(["maya", "alex", "sam"], active)).toBeNull();
  });

  // Two chosen of three, plus a deactivated member's id, matched the count of three and saved as everyone (#1337).
  it("DSP-2: keeps a partial choice partial, whatever leftover ids it carries", () => {
    expect(visibleToSave(["alex", "sam", "leo"], active)).toEqual(["alex", "sam"]);
  });
});
