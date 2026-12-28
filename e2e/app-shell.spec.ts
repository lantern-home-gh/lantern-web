// app-shell.spec.ts: the app shell on the runtime image: a signed-out visit to /app goes to /login, and signed in, the
// sidebar and Settings pages work without a page load.

// Signed in with the state the setup project saved, the sidebar and the Settings pages change the URL without a page
// load and keep working after the server has gone away (every request is blocked once the app is loaded); the member
// chips keep their choice in the URL; sign-out ends the session.

import { expect, test } from "@playwright/test";
import { E2E_ADMIN, E2E_AUTH, E2E_SETUP } from "./household.ts";

test.describe("APP-1: the app needs a session", () => {
  test("sends a signed-out visit to /login", async ({ page }) => {
    await page.goto("/app");
    await expect(page).toHaveURL(/\/login$/);
    await page.goto("/app/more/settings");
    await expect(page).toHaveURL(/\/login$/);
  });
});

test.describe("APP-2: the companion app shell", () => {
  test.use({ storageState: E2E_AUTH.admin });

  test("the sidebar and views change the URL and keep working with the server gone", async ({
    page,
  }) => {
    // The app opens on Home (DASH-1); the calendar is a tab beside it.
    await page.goto("/app");
    await expect(page.getByRole("region", { name: "Home" })).toBeVisible();
    const sections = page.getByRole("navigation", { name: "Sections" });
    await expect(sections.getByRole("link", { name: "Home", exact: true })).toHaveAttribute(
      "aria-current",
      "page",
    );
    await sections.getByRole("link", { name: "Calendar", exact: true }).click();
    await expect(page).toHaveURL(/\/app\/calendar$/);
    await expect(page.getByRole("region", { name: "Calendar" })).toBeVisible();
    // The member chips are there, all pressed, in setup order.
    const chips = page.getByRole("group", { name: "Members" });
    const names = [E2E_ADMIN.name, ...E2E_SETUP.members.map((member) => member.name)];
    await expect(chips.getByRole("button")).toHaveCount(names.length);
    for (const [index, name] of names.entries()) {
      const chip = chips.getByRole("button").nth(index);
      await expect(chip).toHaveAccessibleName(new RegExp(name));
      await expect(chip).toHaveAttribute("aria-pressed", "true");
    }

    // Walk every view once while the server is there, so the data each one needs is in the cache.
    await sections.getByRole("link", { name: "All settings" }).click();
    await expect(page).toHaveURL(/\/app\/more\/settings$/);
    await expect(sections.getByRole("link", { name: "All settings" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    await sections.getByRole("link", { name: "Family", exact: true }).click();
    await expect(page).toHaveURL(/\/app\/more\/settings\/family$/);
    await expect(page.getByRole("navigation", { name: "Family" }).getByRole("link")).toHaveCount(
      1 + E2E_SETUP.members.length,
    );

    // The server goes away: every request from now on fails.
    await page.route("**/*", (route) => route.abort());

    await page.getByRole("button", { name: "Back" }).click();
    await expect(page).toHaveURL(/\/app\/more\/settings$/);
    await sections.getByRole("link", { name: "Calendar", exact: true }).click();
    await expect(page).toHaveURL(/\/app\/calendar$/);
    await expect(page.getByRole("region", { name: "Calendar" })).toBeVisible();
    await sections.getByRole("link", { name: "All settings" }).click();
    await expect(page).toHaveURL(/\/app\/more\/settings$/);
    await expect(page.getByRole("main").getByRole("link", { name: /Household/ })).toBeVisible();
    await page.goBack();
    await expect(page).toHaveURL(/\/app\/calendar$/);
    await expect(page.getByRole("region", { name: "Calendar" })).toBeVisible();

    // A chip toggles a member off and writes the choice to the URL.
    await chips.getByRole("button", { name: E2E_SETUP.members[0].name }).click();
    await expect(page).toHaveURL(/\/app\/calendar\?members=/);
    await expect(chips.getByRole("button", { name: E2E_SETUP.members[0].name })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
    await expect(chips.getByRole("button", { name: E2E_ADMIN.name })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });
});

test.describe("APP-2: More", () => {
  // Signed in: without a session of its own, /app went to /login and the person menu never showed.
  test.use({ storageState: E2E_AUTH.admin });
  // More (notifications, password, buddy, phones) is reached from the person menu, its only way in (#1252).
  test("the person menu opens More", async ({ page }) => {
    await page.goto("/app");
    await page.getByRole("button", { name: /appearance, More, and sign out/ }).click();
    await page.getByRole("menuitem", { name: "More" }).click();
    await expect(page).toHaveURL(/\/app\/more$/);
    await expect(page.getByRole("link", { name: /Notifications/ })).toBeVisible();
  });
});

test.describe("APP-2: sign-out", () => {
  // Its own session: signing out ends it on the server, and the shared one must stay valid for the other tests.
  test.use({ storageState: E2E_AUTH.adminDisposable });

  test("sign-out returns to /login and the app no longer opens", async ({ page }) => {
    await page.goto("/app");
    // The person at the sidebar's foot opens a menu with sign-out.
    await page.getByRole("button", { name: /appearance, More, and sign out/ }).click();
    await page.getByRole("menuitem", { name: "Sign out" }).click();
    await expect(page).toHaveURL(/\/login$/);
    await page.goto("/app");
    await expect(page).toHaveURL(/\/login$/);
  });
});
