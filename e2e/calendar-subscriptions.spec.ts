// calendar-subscriptions.spec.ts: subscribed calendars on the runtime image, from an iCloud-style calendar the test
// process serves on the test network, never the internet.

// The calendar is shifted to 2033, away from the other tests' months. A link into a private network is refused (SPEC
// Section 9), one that doesn't work is explained, a working one subscribes and its events appear on the week view,
// read-only but assignable to a member, Sync now reports its status, a link that stops working shows its fix on the
// Integrations page, and unsubscribing removes it.

import { readFileSync } from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { expect, test } from "@playwright/test";
import { E2E_AUTH } from "./household.ts";

const FIXTURE = readFileSync(
  new URL("../packages/core/src/feeds/fixtures/icloud-family.ics", import.meta.url),
  "utf8",
).replaceAll("2031", "2033");

test("CAL-5: subscribe to a calendar link, see its events, sync it, and unsubscribe", async ({
  browser,
}) => {
  // Set to make the fake provider answer 404, as a link that stopped working does.
  let gone = false;
  const server = http.createServer((request, response) => {
    if (request.url !== "/family.ics" || gone) {
      response.writeHead(404).end();
      return;
    }
    response
      .writeHead(200, { "Content-Type": "text/calendar; charset=utf-8", ETag: '"e2e"' })
      .end(FIXTURE);
  });
  await new Promise<void>((resolve) => {
    server.listen(0, "0.0.0.0", resolve);
  });
  // `test` is this container's name on the test network (check-in-docker.sh runs it with --use-aliases), and the only
  // private host the stack lets the app fetch from (APP_ALLOW_PRIVATE_FETCH).
  const origin = `http://test:${String((server.address() as AddressInfo).port)}`;
  const context = await browser.newContext({
    storageState: E2E_AUTH.admin,
    viewport: { width: 390, height: 844 },
  });
  const page = await context.newPage();
  try {
    await page.goto("/app/more/settings/calendars");
    await page.getByRole("button", { name: "Subscribe to a calendar" }).click();
    await expect(
      page.getByRole("heading", { name: "Subscribe to a calendar", level: 1 }),
    ).toBeVisible();

    // SPEC Section 9: a link into a private network (here, the cloud metadata address) is refused before connecting.
    // The steps follow the link: Apple's at first, Google's once a Google link is pasted.
    await expect(page.getByText("Getting the link for an Apple calendar")).toBeVisible();
    await page
      .getByLabel("Calendar link")
      .fill("https://calendar.google.com/calendar/ical/x%40gmail.com/private-0123/basic.ics");
    await expect(page.getByText("Getting the link for a Google calendar")).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Google Calendar", pressed: true }),
    ).toBeVisible();

    await page.getByLabel("Calendar link").fill("http://169.254.169.254/latest/meta-data/");
    await page.getByLabel("Name").fill("Riveras on iCloud");
    await page.getByRole("button", { name: "Subscribe", exact: true }).click();
    await expect(
      page.getByRole("alert").filter({ hasText: "That link leads into a private network" }),
    ).toBeVisible();

    // A link with nothing behind it: the reason and its fix, and nothing saved.
    await page.getByLabel("Calendar link").fill(`${origin}/missing.ics`);
    await page.getByLabel("Name").fill("Riveras on iCloud");
    await page.getByRole("button", { name: "Subscribe", exact: true }).click();
    // Filtered: Next.js's route announcer is an empty alert of its own.
    await expect(
      page.getByRole("alert").filter({ hasText: "Nothing is at that link." }),
    ).toBeVisible();

    await page.getByLabel("Calendar link").fill(`${origin}/family.ics`);
    await page.getByRole("button", { name: "Subscribe", exact: true }).click();
    await expect(page).toHaveURL(/\/app\/more\/settings\/calendars$/);
    const row = page.getByRole("link", { name: /Riveras on iCloud/ });
    await expect(row).toContainText("Synced");

    // The feed's events on the calendar: the series on its Tuesday and Thursday, and the moved occurrence.
    await page.goto("/app?date=2033-10-12&view=week");
    const soccer = page.getByRole("button", { name: /^Soccer practice/ }).first();
    await expect(soccer).toBeVisible();

    // CAL-7: an imported event is read-only, says where it came from, and takes only who it is for.
    await soccer.click();
    const detail = page.getByRole("dialog", { name: /^Soccer practice/ });
    await expect(detail.getByText("Riveras on iCloud")).toBeVisible();
    await expect(detail.getByText(/Read-only here/)).toBeVisible();
    await expect(detail.getByRole("button", { name: "Edit" })).toHaveCount(0);
    await expect(detail.getByRole("button", { name: "Delete" })).toHaveCount(0);
    await detail.getByRole("button", { name: "Who's it for?" }).click();
    const assign = page.getByRole("dialog", { name: "Who is it for?" });
    await assign.getByRole("button", { name: "Kit" }).click();
    await assign.getByRole("button", { name: "Save" }).click();
    await expect(assign).toHaveCount(0);
    await soccer.click();
    await expect(
      page.getByRole("dialog", { name: /^Soccer practice/ }).getByRole("img", { name: "Kit" }),
    ).toBeVisible();
    await page.keyboard.press("Escape");

    // CAL-7: hiding takes the whole series off the calendar until it is shown again from Settings.
    await soccer.click();
    await page
      .getByRole("dialog", { name: /^Soccer practice/ })
      .getByRole("button", { name: "Hide" })
      .click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Hide" }).click();
    await expect(page.getByRole("button", { name: /^Soccer practice/ })).toHaveCount(0);

    await page.goto("/app/more/settings/calendars");
    await row.click();
    await expect(page.getByText(/^From /)).toBeVisible();
    await page.getByRole("button", { name: "Show Soccer practice again" }).click();
    await expect(page.getByText("No events are hidden.", { exact: false })).toBeVisible();
    await page.getByLabel("Check for changes").selectOption("60");
    await expect(page.getByLabel("Check for changes")).toHaveValue("60");
    await page.getByRole("button", { name: "Sync now" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Synced" })).toBeVisible();

    // OPS-3: a link that stopped working shows on the Integrations page with its fix.
    gone = true;
    await page.goto("/app/more/settings/integrations");
    await page.getByRole("button", { name: "Sync now: Riveras on iCloud" }).click();
    await expect(
      page.getByRole("status").filter({ hasText: "Nothing is at that link." }),
    ).toBeVisible();
    gone = false;
    await page.goto("/app/more/settings/calendars");
    await row.click();

    await page.getByRole("button", { name: "Unsubscribe" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Unsubscribe" }).click();
    await expect(page).toHaveURL(/\/app\/more\/settings\/calendars$/);
    await expect(page.getByRole("link", { name: /Riveras on iCloud/ })).toHaveCount(0);
    await page.goto("/app?date=2033-10-12&view=week");
    await expect(page.getByRole("button", { name: /^Soccer practice/ })).toHaveCount(0);
  } finally {
    await context.close();
    await new Promise((resolve) => {
      server.close(resolve);
    });
  }
});
