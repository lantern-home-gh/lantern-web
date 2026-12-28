// session-end.spec.ts: a session the server ends takes the app's offline cache with it, on the runtime image (ASVS
// 14.3.1): an admin resets a member's login, and the member's open app clears its cache and goes to sign-in.

import { expect, test } from "@playwright/test";
import { cacheSaved } from "./offline-cache.ts";
import { E2E_BASE_URL } from "./display.ts";
import { E2E_AUTH, finishOnboarding } from "./household.ts";

test("ASVS 14.3.1: a login reset elsewhere clears this browser's offline cache", async ({
  browser,
}) => {
  const admin = await browser.newContext({ baseURL: E2E_BASE_URL, storageState: E2E_AUTH.admin });
  const added = await admin.request.post("/api/v1/members", {
    data: { name: "Lee E2E", color: "mint", role: "adult" },
  });
  expect(added.status()).toBe(201);
  const { id } = (await added.json()) as { id: string };
  const email = "lee-e2e@example.com";
  const given = await admin.request.put(`/api/v1/members/${id}/login`, {
    data: { email, password: "lee-e2e-passphrase" },
  });
  expect(given.status(), await given.text()).toBe(200);

  const { origin } = new URL(E2E_BASE_URL);
  // As the config's own state: the HTTPS notice acknowledged, and nobody signed in.
  const context = await browser.newContext({
    baseURL: E2E_BASE_URL,
    storageState: {
      cookies: [],
      origins: [
        { origin, localStorage: [{ name: "lantern.insecure-context-acknowledged", value: "1" }] },
      ],
    },
  });
  try {
    const page = await context.newPage();
    const signedIn = await page.request.post("/api/auth/sign-in/email", {
      data: { email, password: "lee-e2e-passphrase" },
      headers: { origin },
    });
    expect(signedIn.status()).toBe(200);
    // The welcome would open on Home and hide the sidebar's navigation from the accessibility tree.
    await finishOnboarding(page.request);
    await page.goto("/app");
    await expect(page.getByRole("navigation", { name: "Sections" })).toBeVisible();
    // The cache is written at most once a second; it holds the member's own name once it has been.
    await expect.poll(() => cacheSaved(page, "Lee E2E")).toBe(true);

    // The admin resets the login, which ends every session of it on the server.
    const reset = await admin.request.put(`/api/v1/members/${id}/login`, {
      data: { email, password: "another-lee-passphrase" },
    });
    expect(reset.status()).toBe(200);
    await page.reload();
    await expect(page).toHaveURL(/\/login$/);
    expect(await cacheSaved(page)).toBe(false);
  } finally {
    await context.close();
    await admin.request.delete(`/api/v1/members/${id}`);
    await admin.close();
  }
});
