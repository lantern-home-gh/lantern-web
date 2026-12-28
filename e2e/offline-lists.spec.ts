// offline-lists.spec.ts: offline lists on the runtime image: a phone with no signal adds items and checks one off, and
// every changed row shows as waiting.

// The rows still show as waiting after a reload with the server gone, and within 5 seconds of the phone being back in
// touch the server has each item exactly once.

import { expect, test } from "@playwright/test";
import { E2E_BASE_URL } from "./display.ts";
import { E2E_AUTH } from "./household.ts";
import { startLocalOrigin } from "./local-origin.ts";
import { cacheSaved } from "./offline-cache.ts";

test("LST-7: a phone with no signal adds and checks items, reloads offline with every row still [data-pending], and within 5 s of reconnecting the server has each item exactly once", async ({
  browser,
  baseURL,
}) => {
  test.skip(
    process.env.PLAYWRIGHT_WS_ENDPOINT === undefined,
    "Needs the remote browser, whose localhost reaches this process.",
  );
  // The reconnect after the server comes back can wait out the stream's backoff, up to a minute.
  test.setTimeout(180_000);
  const origin = await startLocalOrigin(baseURL ?? "");
  const admin = await browser.newContext({ baseURL: E2E_BASE_URL, storageState: E2E_AUTH.admin });
  const created = await admin.request.post("/api/v1/lists", {
    data: { name: "Lake trip E2E", color: "teal", icon: "🏕️", type: "generic" },
  });
  expect(created.status(), await created.text()).toBe(201);
  const list = (await created.json()) as { id: string };
  const tent = await admin.request.post(`/api/v1/lists/${list.id}/items`, {
    data: { text: "Tent" },
  });
  expect(tent.status(), await tent.text()).toBe(201);
  const items = async () =>
    (
      (await (await admin.request.get("/api/v1/lists")).json()) as {
        id: string;
        items: { text: string; quantity: number | null; checked: boolean }[];
      }[]
    ).find((entry) => entry.id === list.id)?.items ?? [];
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });
  try {
    await context.addCookies(
      (await admin.cookies()).map((cookie) => ({ ...cookie, domain: "localhost", secure: false })),
    );
    const page = await context.newPage();
    await page.goto(`${origin.url}/app/lists/${list.id}`);
    const column = page.getByRole("region", { name: "Lake trip E2E" });
    await expect(column.getByRole("checkbox", { name: "Tent" })).toBeVisible();
    await page.evaluate("navigator.serviceWorker.ready.then(() => true)");
    await expect.poll(() => cacheSaved(page, "Tent")).toBe(true);

    // The signal goes; the phone notices.
    origin.setReachable(false);
    const offline = page.getByRole("status").filter({ hasText: /^Offline/ });
    await expect(offline).toBeVisible({ timeout: 15_000 });

    const field = page.getByLabel("Add an item to Lake trip E2E");
    await field.fill("Sleeping bags");
    await field.press("Enter");
    await field.fill("2 fishing rods");
    await field.press("Enter");
    await column.getByRole("checkbox", { name: "Tent" }).click();
    await column.getByRole("button", { name: "Checked (1)" }).click();
    const waiting = column.locator("[data-pending]");
    for (const text of ["Sleeping bags", "fishing rods", "Tent"]) {
      await expect(waiting.filter({ hasText: text })).toBeVisible();
    }

    // A reload with the server still gone: the rows and their queued writes come back from IndexedDB, once saved.
    await expect.poll(() => cacheSaved(page, "fishing rods")).toBe(true);
    await page.reload();
    await expect(column.getByRole("checkbox", { name: "Sleeping bags" })).toBeVisible({
      timeout: 30_000,
    });
    await column.getByRole("button", { name: "Checked (1)" }).click();
    for (const text of ["Sleeping bags", "fishing rods", "Tent"]) {
      await expect(waiting.filter({ hasText: text })).toBeVisible();
    }
    await expect(offline).toBeVisible({ timeout: 15_000 });
    expect((await items()).map((item) => item.text)).toEqual(["Tent"]);

    // Back in touch (the badge goes), the writes land within 5 seconds, each once.
    origin.setReachable(true);
    await expect(offline).toHaveCount(0, { timeout: 90_000 });
    await expect
      .poll(
        async () =>
          (await items())
            .map((item) => `${item.text}:${String(item.quantity)}:${String(item.checked)}`)
            .sort(),
        { timeout: 5000 },
      )
      .toEqual(["Sleeping bags:null:false", "Tent:null:true", "fishing rods:2:false"]);
    await expect(waiting).toHaveCount(0);
  } finally {
    await admin.request.delete(`/api/v1/lists/${list.id}`);
    await context.close();
    await admin.close();
    await origin.stop();
  }
});
