// document-title.test.ts: the tab's title rule, and a page's name winning over its section's whichever claims first.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { claimTitle, documentTitle } from "./document-title";

describe("documentTitle", () => {
  it("names the page, then its section, then the document", () => {
    expect(documentTitle("Lantern", "Lists", "Products")).toBe("Products · Lists · Lantern");
  });

  it("names a section's own screen by the section alone", () => {
    expect(documentTitle("Lantern", "Chores", undefined)).toBe("Chores · Lantern");
  });

  it("names a page called as its section is once", () => {
    // Settings' own screen, inside the Settings section; Import with AI's import, inside its section.
    expect(documentTitle("Lantern", "Settings", "Settings")).toBe("Settings · Lantern");
  });

  it("leaves out an empty name", () => {
    // A calendar or a list whose name is still being typed.
    expect(documentTitle("Lantern", "Settings", "")).toBe("Settings · Lantern");
  });

  it("names a page outside any section in front of the document", () => {
    expect(documentTitle("Lantern", undefined, "Password")).toBe("Password · Lantern");
  });

  it("is the document's own title when nothing is named", () => {
    expect(documentTitle("Lantern", undefined, undefined)).toBe("Lantern");
  });
});

describe("claimTitle", () => {
  const page = { title: "Lantern" };

  beforeEach(() => {
    vi.stubGlobal("document", page);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("keeps the page's name when its shell claims after it", () => {
    // #1401: children's effects run before their parents', so the page claims first and the shell second, and the
    // shell's section used to replace the page's name.
    const releasePage = claimTitle("page", "Products");
    const releaseSection = claimTitle("section", "Lists");
    expect(page.title).toBe("Products · Lists · Lantern");
    releasePage();
    expect(page.title).toBe("Lists · Lantern");
    releaseSection();
    expect(page.title).toBe("Lantern");
  });

  it("follows the latest page when one replaces another in the same commit", () => {
    const releaseSection = claimTitle("section", "Chores");
    const releaseHistory = claimTitle("page", "History");
    const releaseRecap = claimTitle("page", "Weekly recap");
    releaseHistory();
    expect(page.title).toBe("Weekly recap · Chores · Lantern");
    releaseRecap();
    releaseSection();
  });

  it("releases each claim once, leaving another claim of the same name", () => {
    const releaseSection = claimTitle("section", "More");
    const first = claimTitle("page", "Password");
    const second = claimTitle("page", "Password");
    first();
    first();
    expect(page.title).toBe("Password · More · Lantern");
    second();
    expect(page.title).toBe("More · Lantern");
    releaseSection();
  });
});
