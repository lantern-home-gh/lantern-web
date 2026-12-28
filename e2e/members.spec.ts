// members.spec.ts: Settings → Family on the runtime image, as the admin the setup project signed in: a child and an
// adult added, and the adult given a login and a PIN.

// The adult then signs in, skipping the welcome, and sees no Settings. Better Auth allows three sign-in attempts per ten
// seconds for the whole stack, so the one sign-in here waits the window out when the sign-in tests just used it up
// (signInThroughForm).

import { expect, test } from "@playwright/test";
import { E2E_AUTH, signInThroughForm } from "./household.ts";

const ADULT = { name: "Rae", email: "rae@example.com", password: "rae-first-password" };

test.describe("MEM-1, MEM-2: Family settings", () => {
  test.use({ storageState: E2E_AUTH.admin });

  test("an admin adds a child and an adult, and gives the adult a login and a PIN", async ({
    page,
  }) => {
    await page.goto("/app/more/settings/family");
    await expect(page.getByRole("heading", { name: "Family", level: 1 })).toBeVisible();

    // A child, with an emoji and a birthday.
    await page.getByRole("button", { name: "Add a family member" }).click();
    await expect(page).toHaveURL(/\/app\/more\/settings\/family\/new$/);
    await page.getByLabel("Name", { exact: true }).fill("Nova");
    await page.getByRole("radio", { name: "Lime" }).check();
    await page.getByLabel("Emoji avatar").fill("🦄");
    await page.getByLabel("Birthday").fill("2020-04-01");
    await page.getByRole("button", { name: "Add member" }).click();
    await expect(page).toHaveURL(/\/app\/more\/settings\/family$/);
    const nova = page.getByRole("link", { name: /Nova/ });
    await expect(nova).toBeVisible();
    await expect(nova).toContainText("Child");

    // An adult.
    await page.getByRole("button", { name: "Add a family member" }).click();
    await page.getByLabel("Name", { exact: true }).fill(ADULT.name);
    await page.getByRole("button", { name: "Adult", exact: true }).click();
    await page.getByRole("button", { name: "Add member" }).click();
    const rae = page.getByRole("link", { name: new RegExp(ADULT.name) });
    await expect(rae).toContainText("Adult");

    // Their login and PIN, from the editor.
    await rae.click();
    await expect(page.getByRole("heading", { name: ADULT.name, level: 1 })).toBeVisible();
    await page.getByRole("button", { name: "Give a login" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Email").fill(ADULT.email);
    await dialog.getByLabel("Password").fill(ADULT.password);
    await dialog.getByRole("button", { name: "Save" }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByText(ADULT.email)).toBeVisible();
    await page.getByRole("button", { name: "Set PIN" }).click();
    await page.getByRole("dialog").getByLabel("PIN").fill("1357");
    await page.getByRole("dialog").getByRole("button", { name: "Save" }).click();
    await expect(page.getByRole("dialog")).toBeHidden();
    await expect(page.getByText("A PIN is set.")).toBeVisible();

    // The last admin can't demote themselves.
    await page.getByRole("button", { name: "Back" }).click();
    await page.getByRole("link", { name: /Jo Doe/ }).click();
    await page.getByRole("button", { name: "Adult", exact: true }).click();
    await page.getByRole("button", { name: "Save" }).click();
    // Scoped to the form: Next.js's route announcer is an alert too.
    await expect(page.locator("form").getByRole("alert")).toHaveText(
      "Lantern needs at least one admin who can sign in.",
    );
  });
});

test.describe("MEM-1: an adult's view", () => {
  test("the adult signs in and sees no Settings", async ({ page }) => {
    await page.goto("/login");
    // The sign-in tests run just before this file and may have used up the window; it's waited out if so.
    await signInThroughForm(page, ADULT);
    await expect(page).toHaveURL(/\/app$/);
    const tabs = page.getByRole("navigation", { name: "Sections" });
    // The sidebar names the adult at its foot and has no Settings or Displays for them.
    await expect(
      page.getByRole("button", { name: `${ADULT.name}: appearance, More, and sign out` }),
    ).toBeVisible();
    await expect(tabs.getByRole("link", { name: "All settings" })).toHaveCount(0);
    await expect(tabs.getByRole("link", { name: "Displays" })).toHaveCount(0);
    await page.goto("/app/more/settings");
    await expect(page.getByText("Only an admin can change settings.")).toBeVisible();
  });
});
