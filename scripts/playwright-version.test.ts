// playwright-version.test.ts: fails when the Playwright browser image and the @playwright/test package drift apart.
// The test runner refuses to connect to a browser server of another version, so the E2E tests would break.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const repoRoot = join(import.meta.dirname, "..");
const packageJson = JSON.parse(readFileSync(join(repoRoot, "package.json"), "utf8")) as {
  devDependencies: Record<string, string>;
};
const dockerfile = readFileSync(join(repoRoot, "docker", "playwright.Dockerfile"), "utf8");

describe("Playwright versions", () => {
  const version = packageJson.devDependencies["@playwright/test"];

  it("pins @playwright/test exactly", () => {
    expect(version).toMatch(/^\d+\.\d+\.\d+$/);
  });

  it("uses the same version for the browser image and the server package", () => {
    expect(dockerfile).toMatch(
      new RegExp(`^FROM mcr\\.microsoft\\.com/playwright:v${String(version)}-`, "m"),
    );
    expect(dockerfile).toContain(`playwright@${String(version)} `);
  });
});
