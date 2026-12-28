// ai-off.spec.ts: with the AI provider at None, the test stack's default, no AI shows anywhere: no Import with AI in the
// sidebar or Home's quick add, and the Imports address says AI is off; duplicate products still work, on the rules.

// The Products page's duplicates (LST-11) call no AI route. This is the browser half of AI's acceptance (SPEC 6.11); the server half is provider.int.test.ts.

import { expect, test } from "@playwright/test";
import { E2E_BASE_URL } from "./display.ts";
import { E2E_AUTH } from "./household.ts";

test("AI-1: with the provider at None, an admin sees no AI anywhere", async ({ browser }) => {
  const context = await browser.newContext({ baseURL: E2E_BASE_URL, storageState: E2E_AUTH.admin });
  const page = await context.newPage();
  // Every request to the AI routes but the status, which every screen reads before showing any AI.
  const aiCalls: string[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (url.pathname.startsWith("/api/v1/ai/") && url.pathname !== "/api/v1/ai/status") {
      aiCalls.push(url.pathname);
    }
  });
  try {
    const status = page.waitForResponse("**/api/v1/ai/status");
    await page.goto("/app");
    expect(await (await status).json()).toEqual({ enabled: false, vision: false });
    const sidebar = page.getByRole("navigation", { name: "Sections" });
    await expect(sidebar.getByRole("link", { name: "Calendar", exact: true })).toBeVisible();
    await expect(sidebar.getByRole("link", { name: "Import with AI" })).toHaveCount(0);

    await page.goto("/app/imports");
    await expect(
      page.getByText("AI is off. An admin can turn it on in Settings → AI."),
    ).toBeVisible();
    await expect(page.getByRole("button", { name: "Read with AI" })).toHaveCount(0);

    // LST-11: duplicates need no AI, so Find duplicates shows all the same. Pressing it queues a job, which the route's
    // own test covers; the test stack has no worker to run it.
    await page.goto("/app/lists/products");
    await expect(page.getByRole("heading", { name: "Products" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Find duplicates" })).toBeEnabled();
    expect(aiCalls).toEqual([]);
  } finally {
    await context.close();
  }
});

test("AI-1: with the provider at None, Home's quick add on a phone offers no import", async ({
  browser,
}) => {
  const context = await browser.newContext({
    baseURL: E2E_BASE_URL,
    storageState: E2E_AUTH.admin,
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });
  const page = await context.newPage();
  try {
    const status = page.waitForResponse("**/api/v1/ai/status");
    await page.goto("/app");
    await status;
    await page.getByRole("button", { name: "Add", exact: true }).click();
    const chooser = page.getByRole("dialog", { name: "Add" });
    await expect(chooser.getByRole("button", { name: "Event" })).toBeVisible();
    await expect(chooser.getByRole("button", { name: "Import with AI" })).toHaveCount(0);
  } finally {
    await context.close();
  }
});
