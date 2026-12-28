// display-pairing.spec.ts: SPEC Section 13, "pairing a display", on the runtime image: a fresh browser opens /display
// and shows a code; an admin in another browser pairs it from Settings → Displays; the display shows its name.

// Revoking from the app sends the display back to the pairing screen.

import { expect, test } from "@playwright/test";
import { E2E_AUTH } from "./household.ts";

test("two browsers pair a display, and revoking returns it to the pairing screen", async ({
  browser,
}) => {
  const displayContext = await browser.newContext();
  const display = await displayContext.newPage();
  await display.goto("/display");
  const codeText = display.getByTestId("pairing-code");
  await expect(codeText).toBeVisible();
  const code = (await codeText.textContent())?.trim() ?? "";
  expect(code).toMatch(/^[A-Z2-9]{6}$/);

  const adminContext = await browser.newContext({ storageState: E2E_AUTH.admin });
  const app = await adminContext.newPage();
  await app.goto("/app/displays");
  await app.getByRole("button", { name: "Pair a display" }).click();
  const dialog = app.getByRole("dialog", { name: "Pair a display" });
  await dialog.getByLabel("Code").fill(code);
  await dialog.getByLabel("Name").fill("Kitchen E2E");
  await dialog.getByRole("button", { name: "Pair" }).click();
  await expect(dialog).toBeHidden();
  const row = app
    .getByRole("list", { name: "Displays" })
    .getByRole("listitem")
    .filter({ hasText: "Kitchen E2E" });
  await expect(row).toBeVisible();

  // The display polls every three seconds; approval reaches it on the next poll, and Home opens (DASH-1).
  await expect(display.getByRole("region", { name: "Home" })).toBeVisible({ timeout: 10_000 });
  await display.reload();
  await expect(display.getByRole("region", { name: "Home" })).toBeVisible();

  await row.getByRole("button", { name: "Revoke" }).click();
  await app
    .getByRole("alertdialog", { name: "Revoke this display?" })
    .getByRole("button", { name: "Revoke" })
    .click();
  await expect(row).toHaveAttribute("data-revoked", "true");
  await expect(display.getByTestId("pairing-code")).toBeVisible({ timeout: 10_000 });

  await displayContext.close();
  await adminContext.close();
});

// A display may have no touch screen, keyboard, or mouse (#266), so nothing on the pairing screen may wait for a tap:
// a code that couldn't be fetched, as at boot before the network is up, is asked for again, and an expired one is
// replaced.
test("DSP-10: the pairing screen gets a code and replaces an expired one by itself", async ({
  browser,
}) => {
  const context = await browser.newContext();
  const page = await context.newPage();
  let refused = false;
  await page.route("**/api/v1/devices/pairing-codes", async (route) => {
    if (!refused && route.request().method() === "POST") {
      refused = true;
      await route.abort("internetdisconnected");
      return;
    }
    await route.fallback();
  });
  await page.goto("/display");
  const codeText = page.getByTestId("pairing-code");
  await expect(codeText).toBeVisible({ timeout: 15_000 });
  expect(refused).toBe(true);
  const first = (await codeText.textContent())?.trim() ?? "";

  // The server answers a poll for an expired code with a 404.
  const isPoll = (url: URL) => /\/api\/v1\/devices\/pairing-codes\/[A-Z2-9]{6}$/.test(url.pathname);
  await page.route(isPoll, async (route) => {
    await page.unroute(isPoll);
    await route.fulfill({
      status: 404,
      contentType: "application/problem+json",
      body: JSON.stringify({
        type: "about:blank",
        title: "Not Found",
        status: 404,
        code: "not_found",
      }),
    });
  });
  const shown = async () =>
    (await codeText.count()) === 0 ? "" : ((await codeText.textContent()) ?? "").trim();
  await expect
    .poll(
      async () => {
        const now = await shown();
        return /^[A-Z2-9]{6}$/.test(now) && now !== first;
      },
      { timeout: 15_000 },
    )
    .toBe(true);
  await context.close();
});
