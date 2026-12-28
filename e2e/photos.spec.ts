// photos.spec.ts: the Photos tab on a display, on the runtime image: it opens from the rail and shows the library, empty
// in the E2E household, and stays on the display; and a short video's tile and player in the app.

// Photos come only from Immich (SPEC #654), synced by the worker, which the E2E stack doesn't run; the library's reads,
// the grid, and the viewer are covered by integration tests and the components' gallery. The clip's test answers the
// library in the browser (library.ts).

import { expect, test } from "@playwright/test";
import { expectOnDisplay, pairDisplay } from "./display.ts";
import { E2E_AUTH } from "./household.ts";
import { libraryClip, libraryPhoto, serveLibrary, srcOf } from "./library.ts";

test.use({ storageState: E2E_AUTH.admin });

test("PHO-4, DSP-3: a display's Photos tab opens from the rail and shows the library", async ({
  browser,
}) => {
  const display = await pairDisplay(browser, "Photos E2E");
  try {
    const wall = await display.newPage();
    await wall.goto("/display");
    const rail = wall.getByRole("navigation", { name: "Sections" });
    await rail.getByRole("link", { name: "Photos", exact: true }).click();
    await expect(wall).toHaveURL(/\/display\/photos/);
    await expect(wall.getByRole("heading", { name: "Photos" })).toBeVisible();
    await expect(wall.getByText("No photos yet.")).toBeVisible();
    await expectOnDisplay(wall);
  } finally {
    await display.close();
  }
});

// The service worker answers media requests itself, so it's blocked for the made-up library to reach the page.
test.describe("a short video", () => {
  test.use({ serviceWorkers: "block", viewport: { width: 1440, height: 900 } });

  test("PHO-7: a clip's tile names its length, the viewer plays it muted from its poster, and Home shows the poster", async ({
    page,
  }) => {
    const clip = libraryClip(2, "Splash pad E2E", 12_000);
    await serveLibrary(page, { recent: [clip], library: [libraryPhoto(1, "Pancake E2E"), clip] });
    await page.goto("/app/photos");
    // The length is in the tile's name, not only on its badge; a first visit also calls it new.
    const tile = page.getByRole("button", { name: /^Splash pad E2E, video, 12 seconds/ });
    await expect(tile).toContainText("0:12");
    await tile.click();
    const player = page.getByRole("dialog").locator("video");
    await expect(player).toHaveAttribute("src", clip.clip?.url ?? "");
    await expect(player).toHaveAttribute("poster", clip.displayUrl);
    await expect(player).toHaveJSProperty("muted", true);
    await expect(player).toHaveJSProperty("controls", true);

    // Home's card shows a clip's poster as a photo, so the card moves no more than it does for photos.
    await page.goto("/app");
    const card = page.getByRole("region", { name: "Home" }).getByRole("region", { name: "Photos" });
    const current = card.locator('[data-slide="current"]');
    await expect(current).toHaveAttribute("data-photo", clip.id);
    await expect(current.locator("img").last()).toHaveAttribute("src", srcOf(clip.displayUrl));
    await expect(card.locator("video")).toHaveCount(0);
  });
});
