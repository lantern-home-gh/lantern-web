// contributor-pages.test.ts: the contributor reaches Photos and More's own pages, and nothing else.

import { describe, expect, it } from "vitest";
import { contributorMayOpen } from "./contributor-pages";
import { parseAppPath } from "./router";

describe("contributorMayOpen", () => {
  it("APP-5: keeps Photos and its albums", () => {
    expect(contributorMayOpen(parseAppPath("/app/photos"))).toBe(true);
    expect(contributorMayOpen(parseAppPath("/app/photos/links"))).toBe(true);
  });

  // The person menu's More used to bounce straight back to Photos, so a contributor could never change a password.
  it("APP-5: keeps More, the password, the phones, and What's new", () => {
    expect(contributorMayOpen(parseAppPath("/app/more"))).toBe(true);
    expect(contributorMayOpen(parseAppPath("/app/more/password"))).toBe(true);
    expect(contributorMayOpen(parseAppPath("/app/more/apps"))).toBe(true);
    expect(contributorMayOpen(parseAppPath("/app/more/whats-new"))).toBe(true);
  });

  it("APP-5: sends everything else to Photos, More's household pages and notifications too", () => {
    for (const path of [
      "/app",
      "/app/calendar",
      "/app/lists",
      "/app/more/settings",
      "/app/more/settings/family",
      "/app/more/notifications",
      "/app/more/password/extra",
    ]) {
      expect(contributorMayOpen(parseAppPath(path)), path).toBe(false);
    }
  });
});
