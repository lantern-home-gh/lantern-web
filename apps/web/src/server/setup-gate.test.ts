// setup-gate.test.ts: which paths wait for setup, and that the "setup complete" answer is cached once seen but a
// failing lookup isn't.

import { afterEach, describe, expect, it, vi } from "vitest";
import { isSetupComplete, pageNeedsSetup, resetSetupGate } from "./setup-gate";

afterEach(() => {
  resetSetupGate();
});

describe("pageNeedsSetup", () => {
  it("redirects pages, including the root, the app, the display, and sign-in", () => {
    for (const path of [
      "/",
      "/app",
      "/display",
      "/login",
      "/dev/components",
      "/settings/members",
    ]) {
      expect(pageNeedsSetup(path), path).toBe(true);
    }
  });

  it("leaves setup, the API, health, assets, and files alone", () => {
    for (const path of [
      "/setup",
      "/setup/members",
      "/api/v1/setup/status",
      "/api/auth/sign-in/email",
      "/healthz",
      "/readyz",
      "/_next/static/chunks/main.js",
      "/favicon.ico",
      "/manifest.webmanifest",
    ]) {
      expect(pageNeedsSetup(path), path).toBe(false);
    }
  });
});

describe("isSetupComplete", () => {
  it("asks every time until a household exists, then never again", async () => {
    const exists = vi
      .fn<() => Promise<boolean>>()
      .mockResolvedValueOnce(false)
      .mockResolvedValue(true);

    expect(await isSetupComplete(exists)).toBe(false);
    expect(await isSetupComplete(exists)).toBe(true);
    expect(await isSetupComplete(exists)).toBe(true);
    expect(exists).toHaveBeenCalledTimes(2);
  });

  // The database being down must not pin the answer either way, nor read as "not set up": that sent a wall display to
  // /setup and on to the sign-in page during a database restart (#1357).
  it("answers unknown for a failing lookup, without caching it", async () => {
    const exists = vi
      .fn<() => Promise<boolean>>()
      .mockRejectedValueOnce(new Error("down"))
      .mockResolvedValue(true);

    expect(await isSetupComplete(exists)).toBeNull();
    expect(await isSetupComplete(exists)).toBe(true);
  });
});
