// offline.spec.ts: the offline cache on the runtime image: a paired display keeps showing today's calendar with the
// server gone, and signing out leaves no copy behind.

// After a reload with the server gone, the display says it's offline and pages within its month; signing out of the app
// leaves no copy of the household's data in the browser.

import { expect, test } from "@playwright/test";
import { E2E_BASE_URL, pairDisplay } from "./display.ts";
import { E2E_ADMIN, E2E_AUTH, householdDay } from "./household.ts";
import { startLocalOrigin } from "./local-origin.ts";
import { cacheSaved } from "./offline-cache.ts";

test("DSP-8: a display keeps today's calendar with the server gone, and says it's offline", async ({
  browser,
  baseURL,
}) => {
  test.skip(
    process.env.PLAYWRIGHT_WS_ENDPOINT === undefined,
    "Needs the remote browser, whose localhost reaches this process.",
  );
  // A reload with the server gone waits out a failed request or two before the badge shows.
  test.setTimeout(90_000);
  // Service workers need a secure context; the localhost proxy is one, and stopping it is the server going away.
  const origin = await startLocalOrigin(baseURL ?? "");
  const admin = await browser.newContext({ baseURL: E2E_BASE_URL, storageState: E2E_AUTH.admin });
  const today = householdDay();
  const nextWeek = householdDay(7);
  const dayAfter = householdDay(8);
  const ids: string[] = [];
  for (const [title, startDate, endDate] of [
    ["Offline today E2E", today, householdDay(1)],
    ["Offline next week E2E", nextWeek, dayAfter],
  ] as const) {
    const created = await admin.request.post("/api/v1/events", {
      data: { title, when: { allDay: true, startDate, endDate } },
    });
    expect(created.status(), await created.text()).toBe(201);
    ids.push(((await created.json()) as { id: string }).id);
  }
  const paired = await pairDisplay(browser, "Offline E2E", { width: 1920, height: 1080 });
  const context = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
  try {
    // The display's credential, moved to the localhost origin: same cookie, another host.
    await context.addCookies(
      (await paired.cookies()).map((cookie) => ({ ...cookie, domain: "localhost", secure: false })),
    );
    const page = await context.newPage();
    await page.goto(`${origin.url}/display?view=week`);
    await expect(page.getByRole("button", { name: /Offline today E2E/ }).first()).toBeVisible();
    await page.evaluate("navigator.serviceWorker.ready.then(() => true)");
    // Both events saved: today's, and next week's in the display's month.
    await expect.poll(() => cacheSaved(page, "Offline today E2E")).toBe(true);
    await expect.poll(() => cacheSaved(page, "Offline next week E2E")).toBe(true);

    await origin.stop();
    await page.reload();
    await expect(page.getByRole("button", { name: /Offline today E2E/ }).first()).toBeVisible({
      timeout: 30_000,
    });
    await expect(page.getByRole("status").filter({ hasText: /^Offline/ })).toBeVisible({
      timeout: 15_000,
    });
    // Next week was never shown, but it's inside the display's month (DSP-8).
    await page.getByRole("button", { name: "Next week" }).click();
    await expect(page.getByRole("button", { name: /Offline next week E2E/ }).first()).toBeVisible();
  } finally {
    for (const id of ids) await admin.request.delete(`/api/v1/events/${id}?scope=all`);
    await context.close();
    await paired.close();
    await admin.close();
    await origin.stop();
  }
});

test("DSP-8: signing out leaves no copy of the household's data in the browser", async ({
  browser,
}) => {
  // A session of its own: signing out ends it, and the shared one must stay valid for the other tests.
  const context = await browser.newContext({ baseURL: E2E_BASE_URL });
  try {
    const page = await context.newPage();
    await page.goto("/login");
    await page.getByLabel("Email").fill(E2E_ADMIN.email);
    await page.getByLabel("Password").fill(E2E_ADMIN.password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page).toHaveURL(/\/app/);
    // The app opens on Home (DASH-1).
    await expect(page.getByRole("region", { name: "Home" })).toBeVisible();
    await expect.poll(() => cacheSaved(page)).toBe(true);
    expect(await page.evaluate("localStorage.getItem('lantern.cacheOwner')")).toMatch(/^user:/);

    await page.getByRole("button", { name: /appearance, More, and sign out/ }).click();
    await page.getByRole("menuitem", { name: "Sign out" }).click();
    await expect(page).toHaveURL(/\/login$/);
    expect(await cacheSaved(page)).toBe(false);
    expect(await page.evaluate("localStorage.getItem('lantern.cacheOwner')")).toBeNull();
  } finally {
    await context.close();
  }
});
