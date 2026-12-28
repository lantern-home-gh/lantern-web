// release-version.test.ts: the order of release versions, betas included, and that builds from branches have none.

import { describe, expect, it } from "vitest";
import { compareReleases, isReleaseVersion } from "./release-version";

describe("compareReleases", () => {
  it("OPS-8: orders betas before their release and by N, and releases part by part as numbers", () => {
    const ordered = ["0.9.9", "1.0.0-beta.1", "1.0.0-beta.2", "1.0.0-beta.10", "1.0.0", "1.0.1"];
    const shuffled = ["1.0.0", "1.0.0-beta.10", "0.9.9", "1.0.1", "1.0.0-beta.2", "1.0.0-beta.1"];

    expect(shuffled.sort((a, b) => compareReleases(a, b) ?? 0)).toEqual(ordered);
    expect(compareReleases("1.10.0", "1.9.3")).toBe(1);
    expect(compareReleases("1.0.0-beta.3", "0.99.99")).toBe(1);
    expect(compareReleases("1.0.0-beta.2", "1.0.0-beta.2")).toBe(0);
    expect(compareReleases("1.0.0", "1.0.0")).toBe(0);
  });

  // dev and prod deploy <branch>-<sha> builds, which must never be told a release is newer or older.
  it("OPS-8: compares nothing with a build that isn't a release", () => {
    for (const build of [
      "dev",
      "main-0123abc",
      "0.0.0-dryrun",
      "1.0.0-rc.1",
      "1.0.0-beta.0",
      "1.0.0-beta",
      "v1.0.0",
    ]) {
      expect(isReleaseVersion(build)).toBe(false);
      expect(compareReleases(build, "1.0.0")).toBeNull();
      expect(compareReleases("1.0.0", build)).toBeNull();
    }
    expect(isReleaseVersion("1.0.0-beta.1")).toBe(true);
    expect(isReleaseVersion("1.0.0")).toBe(true);
  });
});
