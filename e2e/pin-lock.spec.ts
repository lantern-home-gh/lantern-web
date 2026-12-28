// pin-lock.spec.ts: SPEC Section 13, "the PIN lock", on the runtime image: a display whose no-PIN toggle for events is
// off asks for a PIN before deleting an event.

// The admin taps their avatar, enters their PIN on the pad, and the deletion goes through; the rail then shows who
// unlocked the display.

import { expect, test } from "@playwright/test";
import { pairDisplay } from "./display.ts";
import { E2E_ADMIN, E2E_AUTH } from "./household.ts";

test("deleting an event on a locked display asks for a PIN, then succeeds", async ({ browser }) => {
  const context = await pairDisplay(browser, "Lock E2E", { width: 1920, height: 1080 });
  const admin = await browser.newContext({ storageState: E2E_AUTH.admin });
  const devices = (await (await admin.request.get("/api/v1/devices")).json()) as {
    id: string;
    name: string;
  }[];
  const device = devices.find((candidate) => candidate.name === "Lock E2E");
  if (device === undefined) throw new Error("The display wasn't paired.");
  const locked = await admin.request.patch(`/api/v1/devices/${device.id}`, {
    data: { settings: { permissions: { editEvents: false, editLists: true } } },
  });
  expect(locked.status(), await locked.text()).toBe(200);
  const created = await admin.request.post("/api/v1/events", {
    data: {
      title: "Locked E2E",
      when: {
        allDay: false,
        start: "2031-12-03T10:00:00Z",
        end: "2031-12-03T11:00:00Z",
        tzid: "UTC",
      },
    },
  });
  expect(created.status(), await created.text()).toBe(201);
  await admin.close();

  const display = await context.newPage();
  await display.goto("/display?date=2031-12-03&view=week");
  await display.getByRole("button", { name: "Locked E2E" }).click();
  await display
    .getByRole("dialog", { name: "Locked E2E" })
    .getByRole("button", { name: "Delete" })
    .click();

  // The PIN dialog: the admin's avatar, then the pad.
  const pin = display.getByRole("dialog", { name: "Who's unlocking?" });
  await expect(pin).toBeVisible();
  await pin.getByRole("button", { name: E2E_ADMIN.name }).click();
  await expect(display.getByRole("dialog", { name: `PIN for ${E2E_ADMIN.name}` })).toBeVisible();
  // A wrong PIN first, which shakes and stays.
  for (const digit of "9999") {
    await display.getByRole("button", { name: digit, exact: true }).click();
  }
  await display.getByRole("button", { name: "Unlock", exact: true }).click();
  await expect(display.getByRole("alert")).toContainText("Wrong PIN");
  for (const digit of E2E_ADMIN.pin) {
    await display.getByRole("button", { name: digit, exact: true }).click();
  }
  await display.getByRole("button", { name: "Unlock", exact: true }).click();

  // Elevated: the deletion asked for goes ahead, and the rail shows who unlocked the display.
  const confirm = display.getByRole("alertdialog", { name: "Delete this event?" });
  await expect(confirm).toBeVisible();
  await confirm.getByRole("button", { name: "Delete" }).click();
  await expect(confirm).toBeHidden();
  await expect(display.getByRole("button", { name: "Locked E2E" })).toHaveCount(0);
  await expect(
    display.getByRole("button", { name: `Unlocked as ${E2E_ADMIN.name}. Lock` }),
  ).toBeVisible();
  await context.close();
});
