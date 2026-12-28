// whats-new.test.ts: What's new's rules: how releases compare, which entries a device shows for the last release it
// saw and the one running, when the sheet may open, and that every entry has its words.

import { describe, expect, it } from "vitest";
import en from "../../messages/en.json";
import {
  compareReleases,
  mayOpenWhatsNew,
  planWhatsNew,
  speakingRelease,
  versionKey,
  WHATS_NEW,
  type WhatsNewEntry,
  type WhatsNewGates,
} from "./whats-new";

/** Entries for the rules, newest first, independent of the real list; their item keys don't matter here. */
const ENTRIES: readonly WhatsNewEntry[] = [
  { version: "1.1.0", items: [] },
  { version: "1.0.0", items: [] },
  { version: "1.0.0-rc.1", items: [] },
  { version: "1.0.0-beta.2", items: [] },
  { version: "1.0.0-beta.1", items: [] },
];

/**
 * The versions of the entries a plan shows.
 *
 * @param lastSeen - The release last seen, or null.
 * @param running - The release running.
 * @returns The versions, in the order they show.
 */
function shown(lastSeen: string | null, running: string): string[] {
  return planWhatsNew(lastSeen, running, ENTRIES).entries.map((entry) => entry.version);
}

describe("compareReleases", () => {
  it("OPS-8: orders releases by their numbers", () => {
    expect(compareReleases("1.0.1", "1.0.0")).toBe(1);
    expect(compareReleases("1.2.0", "1.10.0")).toBe(-1);
    expect(compareReleases("2.0.0", "1.99.99")).toBe(1);
    expect(compareReleases("1.0.0", "1.0.0")).toBe(0);
  });

  it("OPS-8: puts a prerelease before its release, and orders prereleases by word then number", () => {
    expect(compareReleases("1.0.0-beta.2", "1.0.0")).toBe(-1);
    expect(compareReleases("1.0.0", "1.0.0-rc.3")).toBe(1);
    expect(compareReleases("1.0.0-beta.1", "1.0.0-beta.2")).toBe(-1);
    // Numerically, not as text: beta.10 follows beta.9.
    expect(compareReleases("1.0.0-beta.10", "1.0.0-beta.9")).toBe(1);
    expect(compareReleases("1.0.0-alpha.5", "1.0.0-beta.1")).toBe(-1);
    expect(compareReleases("1.0.0-rc.1", "1.0.0-beta.7")).toBe(1);
    expect(compareReleases("1.0.1-beta.1", "1.0.0")).toBe(1);
  });

  it("OPS-8: compares nothing that isn't a release", () => {
    for (const other of [
      "dev",
      "main-0123abc",
      "v1.0.0",
      "1.0",
      "01.0.0",
      "1.0.0-beta",
      "1.0.0-Beta.1",
      "",
    ]) {
      expect(compareReleases(other, "1.0.0"), other).toBeNull();
      expect(compareReleases("1.0.0", other), other).toBeNull();
    }
  });
});

describe("speakingRelease", () => {
  it("OPS-8: speaks for the earlier of the server's release and the bundle's", () => {
    expect(speakingRelease("1.0.0-beta.2", "1.0.0-beta.2")).toBe("1.0.0-beta.2");
    // A tab left open across an upgrade, or the phone app's older bundle: only what its words cover.
    expect(speakingRelease("1.0.0-beta.3", "1.0.0-beta.2")).toBe("1.0.0-beta.2");
    // A bundle newer than the server: only what the server runs.
    expect(speakingRelease("1.0.0-beta.1", "1.0.0")).toBe("1.0.0-beta.1");
  });

  it("OPS-8: speaks for nothing when either is a build of a branch", () => {
    expect(speakingRelease("dev", "dev")).toBeNull();
    expect(speakingRelease("1.0.0", "dev")).toBeNull();
    expect(speakingRelease("main-0123abc", "1.0.0")).toBeNull();
  });
});

describe("planWhatsNew", () => {
  it("OPS-8: a device's first visit shows nothing and records the release", () => {
    expect(planWhatsNew(null, "1.0.0", ENTRIES)).toEqual({ entries: [], record: "1.0.0" });
  });

  it("OPS-8: something stored that isn't a release counts as a first visit", () => {
    expect(planWhatsNew("dev", "1.0.0", ENTRIES)).toEqual({ entries: [], record: "1.0.0" });
  });

  // An install can have run only builds that weren't releases (#1674), so its devices have stored nothing; on the
  // first release they ran, a first visit's silence hid What's new from the very people it's for.
  it("OPS-8: shows someone who has used Lantern before the running release's own entry on a device's first visit", () => {
    const plan = planWhatsNew(null, "1.0.0-beta.2", ENTRIES, true);
    expect(plan.entries.map((entry) => entry.version)).toEqual(["1.0.0-beta.2"]);
    expect(plan.record).toBe("1.0.0-beta.2");
    expect(planWhatsNew("dev", "1.0.0-beta.2", ENTRIES, true).entries).toHaveLength(1);
    // A release with no entry has nothing to tell them.
    expect(planWhatsNew(null, "9.9.9", ENTRIES, true)).toEqual({ entries: [], record: "9.9.9" });
  });

  it("OPS-8: shows the running release's entry after an upgrade, and records it", () => {
    const plan = planWhatsNew("1.0.0-beta.1", "1.0.0-beta.2", ENTRIES);
    expect(plan.entries.map((entry) => entry.version)).toEqual(["1.0.0-beta.2"]);
    expect(plan.record).toBe("1.0.0-beta.2");
  });

  it("OPS-8: shows every release skipped since the last seen, newest first, but none past the running one", () => {
    expect(shown("1.0.0-beta.1", "1.0.0")).toEqual(["1.0.0", "1.0.0-rc.1", "1.0.0-beta.2"]);
  });

  it("OPS-8: shows nothing for the release already seen, or an older one after a rollback, and records nothing", () => {
    expect(planWhatsNew("1.0.0", "1.0.0", ENTRIES)).toEqual({ entries: [], record: null });
    expect(planWhatsNew("1.1.0", "1.0.0", ENTRIES)).toEqual({ entries: [], record: null });
  });

  it("OPS-8: an upgrade with no entry shows nothing but records the release", () => {
    expect(planWhatsNew("1.1.0", "1.1.1", ENTRIES)).toEqual({ entries: [], record: "1.1.1" });
  });

  it("OPS-8: a build of a branch shows nothing and records nothing", () => {
    expect(planWhatsNew("1.0.0", "dev", ENTRIES)).toEqual({ entries: [], record: null });
    expect(planWhatsNew(null, "main-0123abc", ENTRIES)).toEqual({ entries: [], record: null });
  });
});

describe("mayOpenWhatsNew", () => {
  const open: WhatsNewGates = {
    demo: false,
    confirmed: true,
    stage: "done",
    insecureNoticeOpen: false,
  };

  it("OPS-8: opens once every gate holds, whatever the stage after the welcome", () => {
    expect(mayOpenWhatsNew(open)).toBe(true);
    expect(mayOpenWhatsNew({ ...open, stage: "checklist" })).toBe(true);
    // A login without a member has no first run to wait for.
    expect(mayOpenWhatsNew({ ...open, stage: null })).toBe(true);
  });

  it("OPS-8: never opens in the demo, before the server answered, over the welcome, or over the HTTPS notice", () => {
    expect(mayOpenWhatsNew({ ...open, demo: true })).toBe(false);
    expect(mayOpenWhatsNew({ ...open, confirmed: false })).toBe(false);
    expect(mayOpenWhatsNew({ ...open, stage: "welcome" })).toBe(false);
    expect(mayOpenWhatsNew({ ...open, insecureNoticeOpen: true })).toBe(false);
  });
});

describe("WHATS_NEW", () => {
  /** The releases' words, as en.json has them. */
  const words: Readonly<Record<string, Readonly<Record<string, string>> | undefined>> =
    en.app.whatsNew.versions;

  it("OPS-8: lists releases only, each once, newest first", () => {
    const versions = WHATS_NEW.map((entry) => entry.version);
    expect(new Set(versions).size).toBe(versions.length);
    for (const [index, entry] of WHATS_NEW.entries()) {
      const next = WHATS_NEW[index + 1];
      if (next !== undefined) expect(compareReleases(entry.version, next.version)).toBe(1);
      else expect(compareReleases(entry.version, entry.version)).toBe(0);
    }
  });

  it("OPS-8: gives each release a few items, each worded in en.json under its version's key", () => {
    for (const entry of WHATS_NEW) {
      expect(entry.items.length, entry.version).toBeGreaterThanOrEqual(1);
      expect(entry.items.length, entry.version).toBeLessThanOrEqual(5);
      for (const item of entry.items) {
        const [key, name] = item.split(".");
        expect(key, item).toBe(versionKey(entry.version));
        expect(words[key ?? ""]?.[name ?? ""], item).toEqual(expect.any(String));
      }
    }
  });

  it("OPS-8: keys a release's words without the dots a message key can't hold", () => {
    expect(versionKey("1.0.0-beta.1")).toBe("1_0_0-beta_1");
    expect(versionKey("1.0.0-beta.1")).not.toContain(".");
  });
});
