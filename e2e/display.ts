// display.ts: pairs a display for the E2E tests through the API, the way /display and Settings → Displays do it
// between them, so the sync and layout tests start from a paired browser context.

import {
  expect,
  type Browser,
  type BrowserContext,
  type BrowserContextOptions,
  type Page,
} from "@playwright/test";
import { E2E_AUTH } from "./household.ts";

/** Where the stack is, as playwright.config.ts sees it. */
export const E2E_BASE_URL = process.env.E2E_BASE_URL ?? "http://127.0.0.1:3000";

/**
 * A browser context holding a paired display's cookie.
 *
 * @param browser - The browser.
 * @param name - The display's name, as the admin would type it.
 * @param viewport - The display's size; the width also picks its default view.
 * @param viewport.width - Its width.
 * @param viewport.height - Its height.
 * @param options - More of the context's options, such as `serviceWorkers: "block"` for a test that answers the media
 * route itself: the service worker fetches photos where the context's routes don't see them.
 * @returns The context; close it when done.
 */
export async function pairDisplay(
  browser: Browser,
  name: string,
  viewport: { width: number; height: number } = { width: 1920, height: 1080 },
  options: Pick<BrowserContextOptions, "serviceWorkers"> = {},
): Promise<BrowserContext> {
  const context = await browser.newContext({
    ...options,
    baseURL: E2E_BASE_URL,
    viewport,
    storageState: {
      cookies: [],
      origins: [
        {
          origin: new URL(E2E_BASE_URL).origin,
          localStorage: [{ name: "lantern.insecure-context-acknowledged", value: "1" }],
        },
      ],
    },
  });
  const nonce = `e2e-${Math.random().toString(36).slice(2)}-`.padEnd(40, "0");
  const created = await context.request.post("/api/v1/devices/pairing-codes", {
    data: { nonce, viewportWidth: viewport.width },
  });
  expect(created.status(), await created.text()).toBe(201);
  const { code } = (await created.json()) as { code: string };

  const admin = await browser.newContext({ baseURL: E2E_BASE_URL, storageState: E2E_AUTH.admin });
  const approved = await admin.request.post(`/api/v1/devices/pairing-codes/${code}/approve`, {
    data: { name },
  });
  expect(approved.status(), await approved.text()).toBe(201);
  await admin.close();

  // The approving poll sets the device cookie in this context's jar.
  const polled = await context.request.get(`/api/v1/devices/pairing-codes/${code}`, {
    headers: { "X-Pairing-Nonce": nonce },
  });
  expect(polled.status(), await polled.text()).toBe(200);
  expect(((await polled.json()) as { status: string }).status).toBe("approved");
  return context;
}

/**
 * Asserts the page is still on the wall display. A control on a screen shared with the app must never take a display
 * to /app, which has no display route and sends it on to /login (DSP-5, #222); tests call this after each control
 * they press.
 *
 * @param page - The display.
 */
export async function expectOnDisplay(page: Page): Promise<void> {
  await expect(page).toHaveURL(/^https?:\/\/[^/]+\/display(?:[/?#]|$)/);
}
