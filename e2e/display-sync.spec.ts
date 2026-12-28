// display-sync.spec.ts: the M1 Definition of Done's first clause (SPEC Section 14): the desktop app, a phone, and a
// display stay in sync.

// An event created on the phone appears on the display and the desktop within two seconds; edited on the display, the
// change reaches the phone and the desktop within two seconds; deleted on the display after an adult's PIN, it leaves
// both within two seconds.

import { expect, test } from "@playwright/test";
import { E2E_BASE_URL, pairDisplay } from "./display.ts";
import { E2E_ADMIN, E2E_AUTH } from "./household.ts";

/** The DoD's bound. */
const SYNC_TIMEOUT = 2000;

test("M1 DoD: the desktop app, a phone, and a display stay in sync within two seconds", async ({
  browser,
}) => {
  const displayContext = await pairDisplay(browser, "Sync E2E");
  const display = await displayContext.newPage();
  await display.goto("/display?date=2031-06-11");
  await expect(display.getByRole("region", { name: "Calendar" })).toBeVisible();

  const phoneContext = await browser.newContext({
    baseURL: E2E_BASE_URL,
    viewport: { width: 390, height: 844 },
    storageState: E2E_AUTH.admin,
  });
  const phone = await phoneContext.newPage();
  await phone.goto("/app?date=2031-06-11");
  await expect(phone.getByRole("region", { name: "Calendar" })).toBeVisible();

  // The desktop app, at the week that holds the date.
  const desktopContext = await browser.newContext({
    baseURL: E2E_BASE_URL,
    viewport: { width: 1440, height: 900 },
    storageState: E2E_AUTH.admin,
  });
  const desktop = await desktopContext.newPage();
  await desktop.goto("/app?date=2031-06-11&view=week");
  await expect(desktop.getByRole("region", { name: "Calendar" })).toBeVisible();

  // Created on the phone.
  await phone.getByRole("button", { name: "Add event" }).click();
  const editor = phone.getByRole("dialog", { name: "New event" });
  await editor.getByLabel("Title").fill("Sync E2E");
  await editor.getByLabel("Starts").fill("2031-06-11");
  await editor.getByLabel("Start time").fill("12:00");
  await editor.getByLabel("Ends").fill("2031-06-11");
  await editor.getByLabel("End time").fill("13:00");
  await editor.getByRole("button", { name: "Save" }).click();
  await expect(editor).toBeHidden();
  const onDisplay = display.getByRole("button", { name: "Sync E2E" });
  await expect(onDisplay).toBeVisible({ timeout: SYNC_TIMEOUT });
  await expect(desktop.getByRole("button", { name: /^Sync E2E/ })).toBeVisible({
    timeout: SYNC_TIMEOUT,
  });

  // Edited on the display (its no-PIN toggle for events is on by default).
  await onDisplay.click();
  await display
    .getByRole("dialog", { name: "Sync E2E" })
    .getByRole("button", { name: "Edit" })
    .click();
  const edit = display.getByRole("dialog", { name: "Edit event" });
  await edit.getByLabel("Title").fill("Sync E2E (display)");
  await edit.getByRole("button", { name: "Save" }).click();
  await expect(edit).toBeHidden();
  const onPhone = phone.getByRole("button", { name: "Sync E2E (display)" });
  await expect(onPhone).toBeVisible({ timeout: SYNC_TIMEOUT });
  const onDesktop = desktop.getByRole("button", { name: /Sync E2E \(display\)/ });
  await expect(onDesktop).toBeVisible({ timeout: SYNC_TIMEOUT });

  // Deleted on the display, which always takes an adult's PIN, whatever the toggle (MEM-1).
  await display.getByRole("button", { name: "Sync E2E (display)" }).click();
  await display
    .getByRole("dialog", { name: "Sync E2E (display)" })
    .getByRole("button", { name: "Delete" })
    .click();
  await display
    .getByRole("dialog", { name: "Who's unlocking?" })
    .getByRole("button", { name: E2E_ADMIN.name })
    .click();
  for (const digit of E2E_ADMIN.pin) {
    await display.getByRole("button", { name: digit, exact: true }).click();
  }
  await display.getByRole("button", { name: "Unlock", exact: true }).click();
  const confirm = display.getByRole("alertdialog", { name: "Delete this event?" });
  await confirm.getByRole("button", { name: "Delete" }).click();
  await expect(confirm).toBeHidden();
  await expect(onPhone).toHaveCount(0, { timeout: SYNC_TIMEOUT });
  await expect(onDesktop).toHaveCount(0, { timeout: SYNC_TIMEOUT });

  await desktopContext.close();
  await phoneContext.close();
  await displayContext.close();
});
