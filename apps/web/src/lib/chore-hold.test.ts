// chore-hold.test.ts: which chore checks hold to choose who did it, or to skip it.

import { describe, expect, it } from "vitest";
import { choresHold } from "./chore-hold";

describe("choresHold", () => {
  // Anyone's chore asks who did it (#789); every chore offers Skipped (#2033), a member's own included.
  it("CHR-3: holds any open chore for an adult or admin in the app", () => {
    expect(choresHold({ surface: "app", role: "adult", open: true })).toBe(true);
    expect(choresHold({ surface: "app", role: "admin", open: true })).toBe(true);
  });

  // A child may credit only themselves and skip nothing, so for them a hold would offer nothing to choose.
  it("leaves a child's press a tap", () => {
    expect(choresHold({ surface: "app", role: "child", open: true })).toBe(false);
  });

  it("leaves a done chore and a display alone", () => {
    expect(choresHold({ surface: "app", role: "adult", open: false })).toBe(false);
    expect(choresHold({ surface: "display", open: true })).toBe(false);
  });
});
