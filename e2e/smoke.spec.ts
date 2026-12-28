// smoke.spec.ts: the runtime image's web role serves its pages, with their scripts and styles, and its health
// endpoints, as a browser sees them.

import { expect, test, type Page } from "@playwright/test";

/**
 * Collects what can go wrong while a page loads but still leaves its server-rendered HTML on screen: uncaught script
 * errors, and the build's own assets (`/_next/...`) failing to load.
 *
 * @param page - The page to watch, before it navigates.
 * @returns The problems seen so far; it fills as the page loads.
 */
function watchForProblems(page: Page): string[] {
  const problems: string[] = [];
  page.on("pageerror", (error) => problems.push(error.message));
  page.on("requestfailed", (request) => problems.push(`failed: ${request.url()}`));
  page.on("response", (response) => {
    if (response.status() >= 400 && new URL(response.url()).pathname.startsWith("/_next/")) {
      problems.push(`${String(response.status())}: ${response.url()}`);
    }
  });
  return problems;
}

test.describe("pages", () => {
  for (const [path, heading] of [
    ["/display", "Pair this display"],
    ["/login", "Welcome home"],
  ] as const) {
    // The standalone server only serves scripts and styles if the build and the image copied them in; without them the
    // heading still renders, so the test also checks that nothing failed to load.
    test(`${path} renders with its scripts and styles`, async ({ page }) => {
      const problems = watchForProblems(page);

      await page.goto(path);
      await expect(page.getByRole("heading", { name: heading })).toBeVisible();
      await page.waitForLoadState("networkidle");

      expect(problems).toEqual([]);
    });
  }

  test("/ redirects to /app, which sends a signed-out visit on to /login", async ({ page }) => {
    await page.goto("/");

    await expect(page).toHaveURL(/\/login$/);
  });
});

test.describe("health endpoints", () => {
  // The version and SHA are build arguments of the image; a deploy confirms it landed by reading them back (#8).
  test("OPS-2: /healthz reports ok, with the version and SHA the image was built with", async ({
    request,
  }) => {
    const response = await request.get("/healthz");

    expect(response.status()).toBe(200);
    expect(await response.json()).toEqual({
      status: "ok",
      version: process.env.E2E_APP_VERSION ?? "dev",
      sha: process.env.E2E_APP_BUILD_SHA ?? "unknown",
    });
  });

  test("OPS-2: /readyz reports the migrated database ready", async ({ request }) => {
    const response = await request.get("/readyz");

    expect(response.status()).toBe(200);
    expect(await response.json()).toMatchObject({ ready: true, migrations: "ok" });
  });
});
