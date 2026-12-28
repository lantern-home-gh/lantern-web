// screensaver.spec.ts: the screensaver on the runtime image, with the browser's requests for the library and its images
// answered by the test, since photos come from Immich, which the stack doesn't reach.

// After the display's idle minute the slideshow covers the screen it was on, by date from the oldest photo, with its
// caption; it crossfades to the next photo, and never asks for more than the two images after the one on screen; a tap
// ends it and leaves the screen it covered as it was, unreloaded.

import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { installClock } from "./clock.ts";
import { E2E_BASE_URL, expectOnDisplay, pairDisplay } from "./display.ts";
import { E2E_AUTH } from "./household.ts";

const JPEG = readFileSync(
  new URL("../packages/core/src/images/fixtures/jpeg-orientation-6.jpg", import.meta.url),
);

/** Six photos, newest first as GET /photos answers, taken on the 10th to the 5th of March 2024. */
const PHOTOS = Array.from({ length: 6 }, (_, index) => ({
  id: `0190a000-0000-7000-8000-00000000000${String(index)}`,
  status: "ready",
  error: null,
  source: "immich",
  caption: `Picnic ${String(index + 1)}`,
  takenAt: `2024-03-${String(10 - index).padStart(2, "0")}T12:00:00Z`,
  createdAt: "2024-04-01T12:00:00Z",
  width: 1600,
  height: 1200,
  displayUrl: `/api/v1/media/e2e-${String(index)}.display.webp`,
  thumbUrl: `/api/v1/media/e2e-${String(index)}.thumb.webp`,
  kind: "image",
  clipUrl: null,
  durationMs: null,
  hidden: false,
}));

/** By date, the oldest first: the slideshow's order. */
const BY_DATE = [...PHOTOS].reverse();

/**
 * Moves the page's clock on half a second at a time until a check passes, so the timers that follow what it waits for
 * (the next photo's 12 seconds, the 1.5-second fade) haven't run yet. The clock also runs on by itself meanwhile.
 *
 * @param page - The display, its clock installed.
 * @param check - What to wait for.
 */
async function stepUntil(page: Page, check: () => Promise<boolean>): Promise<void> {
  await expect
    .poll(
      async () => {
        if (await check()) return true;
        await page.clock.runFor(500);
        return check();
      },
      { timeout: 60_000, intervals: [200] },
    )
    .toBe(true);
}

test("PHO-3: the screensaver starts after the idle time, crossfades, loads two ahead, and a tap returns", async ({
  browser,
}) => {
  test.setTimeout(90_000);
  // The service worker would fetch the images itself, where the context's routes don't see them.
  const context = await pairDisplay(browser, "Screensaver E2E", undefined, {
    serviceWorkers: "block",
  });
  const admin = await browser.newContext({ baseURL: E2E_BASE_URL, storageState: E2E_AUTH.admin });
  try {
    const devices = (await (await admin.request.get("/api/v1/devices")).json()) as {
      id: string;
      name: string;
    }[];
    const device = devices.find((candidate) => candidate.name === "Screensaver E2E");
    if (device === undefined) throw new Error("The display wasn't paired.");
    const saved = await admin.request.patch(`/api/v1/devices/${device.id}`, {
      data: { settings: { screensaver: { idleMinutes: 1, order: "date" } } },
    });
    expect(saved.status(), await saved.text()).toBe(200);

    await context.route(/\/api\/v1\/photos(\?|$)/, (route) =>
      route.fulfill({ json: { photos: PHOTOS, next: null } }),
    );
    // Only these photos' images: this week's recipe photos, warmed by the shell, go to the server.
    const requested = new Set<string>();
    await context.route(/\/api\/v1\/media\/e2e-/, (route) => {
      requested.add(new URL(route.request().url()).pathname);
      return route.fulfill({ body: JPEG, contentType: "image/jpeg" });
    });

    const page = await context.newPage();
    await installClock(page);
    await page.goto("/display/lists");
    const grocery = page.getByRole("region", { name: "Grocery" });
    await expect(grocery).toBeVisible();
    await page.evaluate("window.lanternE2EMark = true");
    const screensaver = page.getByRole("button", { name: "Return to the display" });

    // Not before the idle minute is up; then on in small steps, so the first photo has most of its time left.
    await page.clock.runFor(30_000);
    await expect(screensaver).toHaveCount(0);
    await stepUntil(page, async () => (await screensaver.count()) === 1);

    const current = page.locator('[data-slide="current"]');
    const ahead = page.locator('[data-slide="ahead"][data-loaded="true"]');
    await expect(current).toHaveAttribute("data-photo", BY_DATE[0]?.id ?? "");
    await expect(current).toHaveAttribute("data-loaded", "true");
    await expect(page.getByTestId("screensaver-caption")).toHaveText("Picnic 6 · 5 March 2024");
    // The photo on screen and the next two, and nothing more, once those two have loaded.
    await expect(ahead).toHaveCount(2);
    expect([...requested].sort()).toEqual(
      BY_DATE.slice(0, 3)
        .map((photo) => photo.displayUrl)
        .sort(),
    );

    // The crossfade: the next photo fades in over the first, which stays beneath it until the fade ends, and one
    // more image is asked for.
    await page.clock.runFor(6_000);
    await stepUntil(
      page,
      async () => (await current.getAttribute("data-photo")) === BY_DATE[1]?.id,
    );
    await expect(page.locator('[data-slide="leaving"]')).toHaveAttribute(
      "data-photo",
      BY_DATE[0]?.id ?? "",
    );
    await expect(current).toHaveCSS("opacity", "1");
    await expect(ahead).toHaveCount(2);
    expect([...requested].sort()).toEqual(
      BY_DATE.slice(0, 4)
        .map((photo) => photo.displayUrl)
        .sort(),
    );
    await page.clock.runFor(2_000);
    await expect(page.locator('[data-slide="leaving"]')).toHaveCount(0);

    // A tap ends it, on the screen it covered, which wasn't reloaded.
    await screensaver.click();
    await expect(screensaver).toHaveCount(0);
    await expect(page).toHaveURL(/\/display\/lists$/);
    await expect(grocery).toBeVisible();
    expect(await page.evaluate("window.lanternE2EMark === true")).toBe(true);
    await expectOnDisplay(page);
  } finally {
    await admin.close();
    await context.close();
  }
});
