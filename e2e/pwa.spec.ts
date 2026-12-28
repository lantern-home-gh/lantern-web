// pwa.spec.ts: the installable app against the production build in the test stack, through a localhost origin
// (local-origin.ts), where service workers exist.

// The app registers its worker, links a manifest named for the environment with PNG icons, and, once the server stops
// answering, still loads the app and display shells from the precache, the app with its data from the offline cache.

import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { E2E_AUTH } from "./household.ts";
import { startLocalOrigin } from "./local-origin.ts";
import { cacheSaved } from "./offline-cache.ts";

interface StoredCookie {
  name: string;
  value: string;
  path: string;
  expires: number;
  httpOnly: boolean;
  sameSite: "Strict" | "Lax" | "None";
}

test("APP-3: the worker registers, the manifest installs, and both shells load with the server stopped", async ({
  browser,
  baseURL,
}) => {
  test.skip(
    process.env.PLAYWRIGHT_WS_ENDPOINT === undefined,
    "Needs the remote browser, whose localhost reaches this process.",
  );
  const origin = await startLocalOrigin(baseURL ?? "");
  const context = await browser.newContext();
  try {
    // The admin's session, moved to the localhost origin: same cookie, another host.
    const state = JSON.parse(readFileSync(E2E_AUTH.admin, "utf8")) as { cookies: StoredCookie[] };
    await context.addCookies(
      state.cookies.map((cookie) => ({ ...cookie, domain: "localhost", secure: false })),
    );
    const page = await context.newPage();
    await page.goto(`${origin.url}/app`);
    await expect(
      page.getByRole("navigation").getByRole("link", { name: "Calendar", exact: true }),
    ).toBeVisible();

    const script = await page.evaluate<string>(
      "navigator.serviceWorker.ready.then((registration) => registration.active.scriptURL)",
    );
    expect(script).toBe(`${origin.url}/serwist/sw.js`);

    // The manifest for this surface, named for the environment (the stack runs as local), with PNG icons.
    const href = await page.locator('link[rel="manifest"]').getAttribute("href");
    expect(href).toBe("/manifests/app.webmanifest");
    // Fetched by the page, so the requests take the browser's route to the proxy.
    const manifest = await page.evaluate<{
      name: string;
      start_url: string;
      icons: { src: string; purpose: string }[];
    }>(`fetch(${JSON.stringify(href)}).then((response) => response.json())`);
    expect(manifest).toMatchObject({ name: "Lantern Dev", start_url: "/app" });
    for (const icon of manifest.icons) {
      const type = await page.evaluate<string>(
        `fetch(${JSON.stringify(icon.src)}).then((response) => response.headers.get("content-type"))`,
      );
      expect(type, icon.src).toBe("image/png");
    }

    // The server stops; a page under /app and the display both still load, from the precached shells. The app
    // renders from its offline cache (DSP-8), which proves its code ran: only the shell and its scripts came from
    // the service worker, and the data from IndexedDB. The badge waits for the stream to fail twice.
    await expect.poll(() => cacheSaved(page)).toBe(true);
    await origin.stop();
    await page.goto(`${origin.url}/app/more/settings`);
    // The sidebar links to Household too; the settings list's row is the second.
    await expect(page.getByRole("link", { name: /Household/ }).last()).toBeVisible({
      timeout: 30_000,
    });
    await expect(page.getByRole("status").filter({ hasText: /^Offline/ })).toBeVisible({
      timeout: 15_000,
    });
    await page.goto(`${origin.url}/display`);
    await expect(page.getByRole("heading", { name: "Pair this display" })).toBeVisible({
      timeout: 30_000,
    });
  } finally {
    await context.close();
    await origin.stop();
  }
});
