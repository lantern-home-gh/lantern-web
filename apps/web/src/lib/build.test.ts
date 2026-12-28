// build.test.ts: how the sidebar names the running build, when a page counts its server's build as new, never for a
// development build, and when a display may reload for it.

// Asleep at once, otherwise only after a minute without input and with no dialog or PIN unlock in the way.

import { describe, expect, it } from "vitest";
import { IDLE_MS, buildStamp, idleEnough, isNewBuild } from "./build";

const SHA = "dcd9abf390e13bd5cf07da22ce0a3d4e27ef36f7";

describe("buildStamp", () => {
  it("names a release with its short commit", () => {
    expect(buildStamp("1.0.0-beta.1", SHA)).toEqual({
      kind: "release",
      version: "1.0.0-beta.1",
      commit: "dcd9abf",
    });
  });

  it("names a release alone where the build has no commit, as the mobile app's bundle", () => {
    expect(buildStamp("1.0.0", "unknown")).toEqual({
      kind: "release",
      version: "1.0.0",
      commit: null,
    });
  });

  it("names a branch's deploy by its branch and commit", () => {
    expect(buildStamp(`main-${SHA}`, SHA)).toEqual({
      kind: "branch",
      branch: "main",
      commit: "dcd9abf",
    });
  });

  // The demo's bundle is built from a branch without APP_BUILD_SHA, so its commit comes from the version.
  it("takes the commit from a branch build's version when the page lacks it", () => {
    expect(buildStamp(`dev-${SHA}`, "unknown")).toEqual({
      kind: "branch",
      branch: "dev",
      commit: "dcd9abf",
    });
  });

  it("names a commit without a branch when the version has none", () => {
    expect(buildStamp("0.0.0-dryrun", SHA)).toEqual({
      kind: "branch",
      branch: null,
      commit: "dcd9abf",
    });
  });

  it("is local for a build from a checkout", () => {
    expect(buildStamp("dev", "unknown")).toEqual({ kind: "local" });
  });
});

describe("isNewBuild", () => {
  it("is a different known build", () => {
    expect(isNewBuild("b2", "b1")).toBe(true);
    expect(isNewBuild("b1", "b1")).toBe(false);
    expect(isNewBuild("unknown", "b1")).toBe(false);
    expect(isNewBuild("b2", "unknown")).toBe(false);
  });
});

describe("idleEnough", () => {
  const quiet = { lastInputAt: 0, now: IDLE_MS, dialogOpen: false, elevated: false, asleep: false };

  it("waits a minute after the last touch", () => {
    expect(idleEnough(quiet)).toBe(true);
    expect(idleEnough({ ...quiet, now: IDLE_MS - 1 })).toBe(false);
  });

  it("never interrupts an open dialog or a PIN unlock", () => {
    expect(idleEnough({ ...quiet, dialogOpen: true })).toBe(false);
    expect(idleEnough({ ...quiet, elevated: true })).toBe(false);
  });

  it("reloads behind the night overlay at once", () => {
    expect(idleEnough({ ...quiet, now: 1, asleep: true })).toBe(true);
  });
});
