// offline-writes.spec.ts: queued writes on the runtime image, made with the server out of reach.

// An event added on a display shows at once, marked as waiting, survives a reload, and reaches the server within 5
// seconds of reconnecting, once; a write the server answers 503, or one in flight at a reload, lands once; and a write
// one person queued is never sent after someone else signs in on the same browser.

import { expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { E2E_BASE_URL, pairDisplay } from "./display.ts";
import { E2E_AUTH, signInThroughForm } from "./household.ts";
import { startLocalOrigin, type LocalOrigin } from "./local-origin.ts";
import { cacheSaved } from "./offline-cache.ts";
import { recordTrail } from "./trail.ts";

const TITLE = "Offline write E2E";

test("DSP-8: an event added offline survives a reload and reaches the server once, soon after reconnecting", async ({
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
  const paired = await pairDisplay(browser, "Offline writes E2E", { width: 1920, height: 1080 });
  const context = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London" }).format(new Date());
  const search = new URLSearchParams({
    start: `${today}T00:00:00Z`,
    end: new Date(Date.parse(`${today}T00:00:00Z`) + 2 * 24 * 3600 * 1000).toISOString(),
  });
  const onServer = async () =>
    (
      (await (await admin.request.get(`/api/v1/events?${search.toString()}`)).json()) as {
        eventId: string;
        title: string;
      }[]
    ).filter((occurrence) => occurrence.title === TITLE);
  try {
    await context.addCookies(
      (await paired.cookies()).map((cookie) => ({ ...cookie, domain: "localhost", secure: false })),
    );
    const page = await context.newPage();
    await page.goto(`${origin.url}/display?view=week`);
    await expect(page.getByRole("region", { name: "Calendar" })).toBeVisible();
    await page.evaluate("navigator.serviceWorker.ready.then(() => true)");
    await expect.poll(() => cacheSaved(page)).toBe(true);

    // The server goes; the display notices.
    origin.setReachable(false);
    const offline = page.getByRole("status").filter({ hasText: /^Offline/ });
    await expect(offline).toBeVisible({ timeout: 15_000 });

    await page.getByRole("button", { name: "Add event" }).click();
    const editor = page.getByRole("dialog", { name: "New event" });
    await editor.getByLabel("Title").fill(TITLE);
    await editor.getByLabel("Starts").fill(today);
    await editor.getByLabel("Start time").fill("12:00");
    await editor.getByLabel("Ends").fill(today);
    await editor.getByLabel("End time").fill("13:00");
    await editor.getByRole("button", { name: "Save" }).click();
    await expect(editor).toHaveCount(0);
    const waiting = page.locator("[data-pending]", { hasText: TITLE });
    await expect(waiting).toBeVisible();

    // A reload with the server still gone: the event and its queued write come back from IndexedDB, once saved there.
    await expect.poll(() => cacheSaved(page, TITLE)).toBe(true);
    await page.reload();
    await expect(page.locator("[data-pending]", { hasText: TITLE })).toBeVisible({
      timeout: 30_000,
    });
    // The reloaded display finds the server gone too, so "back in touch" below is a real reconnection.
    await expect(offline).toBeVisible({ timeout: 15_000 });
    expect(await onServer()).toHaveLength(0);

    // The server comes back; once the display is in touch again (the badge goes), the write lands within 5 seconds.
    origin.setReachable(true);
    await expect(offline).toHaveCount(0, { timeout: 90_000 });
    await expect.poll(async () => (await onServer()).length, { timeout: 5000 }).toBe(1);
    await expect(page.getByRole("button", { name: new RegExp(TITLE) })).toBeVisible();
    await expect(page.locator("[data-pending]", { hasText: TITLE })).toHaveCount(0);
  } finally {
    for (const occurrence of await onServer()) {
      await admin.request.delete(`/api/v1/events/${occurrence.eventId}?scope=all`);
    }
    await context.close();
    await paired.close();
    await admin.close();
    await origin.stop();
  }
});

/** The day the tests below put their events on, far from the others'. */
const DAY = "2031-06-11";

/**
 * The queued writes as the page last saved them, for a failure message (#1513): each one's key, status, whether it's
 * paused, its failure count, and its last failure, with whether the browser says it's online.
 *
 * @param page - The page.
 * @returns A line of text.
 */
function queuedWrites(page: Page): Promise<string> {
  return page.evaluate<string>(`new Promise((resolve) => {
    const request = indexedDB.open("lantern");
    request.onerror = () => { resolve("no cache"); };
    request.onsuccess = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains("query-cache")) { db.close(); resolve("no cache store"); return; }
      const read = db.transaction("query-cache", "readonly").objectStore("query-cache").get("queries");
      read.onsuccess = () => {
        db.close();
        try {
          const saved = JSON.parse(read.result);
          const writes = (saved.clientState?.mutations ?? []).map((m) => JSON.stringify({
            key: m.mutationKey, status: m.state?.status, paused: m.state?.isPaused,
            failures: m.state?.failureCount, reason: String(m.state?.failureReason ?? ""),
          }));
          resolve("online=" + navigator.onLine + " saved=" + saved.timestamp + " " + (writes.join(", ") || "none"));
        } catch (error) { resolve("unparsed: " + String(error)); }
      };
      read.onerror = () => { db.close(); resolve("unread"); };
    };
  })`);
}

/**
 * The admin's app in a context on the proxy's localhost origin, at the week holding {@link DAY}, with its offline
 * cache saved once.
 *
 * @param browser - The browser.
 * @param admin - A context signed in as the admin, whose cookies are copied.
 * @param origin - The proxy.
 * @returns The context and its page.
 */
async function appOnLocalOrigin(
  browser: Browser,
  admin: BrowserContext,
  origin: LocalOrigin,
): Promise<{ context: BrowserContext; page: Page }> {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await context.addCookies(
    (await admin.cookies()).map((cookie) => ({ ...cookie, domain: "localhost", secure: false })),
  );
  const page = await context.newPage();
  await page.goto(`${origin.url}/app?date=${DAY}&view=week`);
  await expect(page.getByRole("region", { name: "Calendar" })).toBeVisible();
  await expect.poll(() => cacheSaved(page)).toBe(true);
  return { context, page };
}

/**
 * Adds an event on {@link DAY} through the editor.
 *
 * @param page - The app.
 * @param title - Its title.
 * @param closes - Whether to wait for the editor to close, which it does once the write is saved or queued; a write
 *   whose request is held leaves it open.
 */
async function addEvent(page: Page, title: string, closes = true): Promise<void> {
  await page.getByRole("button", { name: "Add event" }).click();
  const editor = page.getByRole("dialog", { name: "New event" });
  await editor.getByLabel("Title").fill(title);
  await editor.getByLabel("Starts").fill(DAY);
  await editor.getByLabel("Start time").fill("12:00");
  await editor.getByLabel("Ends").fill(DAY);
  await editor.getByLabel("End time").fill("13:00");
  await editor.getByRole("button", { name: "Save" }).click();
  if (closes) await expect(editor).toHaveCount(0);
}

/**
 * The occurrences with a title on {@link DAY}, as the server has them.
 *
 * @param admin - A context signed in as the admin.
 * @param title - The title.
 * @returns Their event ids.
 */
async function onServerOn(admin: BrowserContext, title: string): Promise<string[]> {
  const search = new URLSearchParams({ start: `${DAY}T00:00:00Z`, end: "2031-06-12T00:00:00Z" });
  const occurrences = (await (
    await admin.request.get(`/api/v1/events?${search.toString()}`)
  ).json()) as { eventId: string; title: string }[];
  return occurrences.filter((occurrence) => occurrence.title === title).map((o) => o.eventId);
}

test.describe("queued writes that meet trouble", () => {
  test.skip(
    process.env.PLAYWRIGHT_WS_ENDPOINT === undefined,
    "Needs the remote browser, whose localhost reaches this process.",
  );

  // A 503 while the server restarts used to be final, and the write was lost (#219).
  test("DSP-8: a write answered 503 is retried and saved exactly once", async ({
    browser,
    baseURL,
  }) => {
    const title = "Retried write E2E";
    const origin = await startLocalOrigin(baseURL ?? "");
    const admin = await browser.newContext({ baseURL: E2E_BASE_URL, storageState: E2E_AUTH.admin });
    const { context, page } = await appOnLocalOrigin(browser, admin, origin);
    try {
      origin.failNext(503, 1);
      await addEvent(page, title);
      await expect
        .poll(async () => (await onServerOn(admin, title)).length, { timeout: 10_000 })
        .toBe(1);
      await expect(page.locator("[data-pending]", { hasText: title })).toHaveCount(0);
      await expect(page.getByText("couldn't be saved")).toHaveCount(0);
      expect(await onServerOn(admin, title)).toHaveLength(1);
    } finally {
      for (const id of await onServerOn(admin, title)) {
        await admin.request.delete(`/api/v1/events/${id}?scope=all`);
      }
      await context.close();
      await admin.close();
      await origin.stop();
    }
  });

  // Only paused writes were saved with the cache, so one whose request was under way at a reload was lost (#219).
  // TODO(#1513): failing since 2026-11-04: the restored write is sent once, that send is dropped, and the write then
  // leaves the queue without another try. Known limit in 1.0.0-beta.1's changelog; turned back on with the fix.
  test.fixme("APP-3: a write in flight at a reload still lands exactly once", async ({
    browser,
    baseURL,
  }) => {
    const title = "In-flight write E2E";
    const origin = await startLocalOrigin(baseURL ?? "");
    const admin = await browser.newContext({ baseURL: E2E_BASE_URL, storageState: E2E_AUTH.admin });
    const { context, page } = await appOnLocalOrigin(browser, admin, origin);
    // What the page saw, for the failure message: failed requests and console errors (#1513).
    const seen: string[] = [];
    page.on("requestfailed", (request) => {
      seen.push(
        `failed ${request.method()} ${new URL(request.url()).pathname}: ${request.failure()?.errorText ?? ""}`,
      );
    });
    page.on("console", (message) => {
      if (message.type() === "error") seen.push(`console: ${message.text().slice(0, 200)}`);
    });
    try {
      // The service worker installed first, as the other offline tests wait for: a reload while it was still
      // installing is one difference from them (#1513).
      await page.evaluate("navigator.serviceWorker.ready.then(() => true)");
      origin.holdWrites(true);
      await addEvent(page, title, false);
      await expect(page.locator("[data-pending]", { hasText: title })).toBeVisible();
      await expect.poll(() => cacheSaved(page, title)).toBe(true);
      await page.reload();
      await expect(page.locator("[data-pending]", { hasText: title })).toBeVisible({
        timeout: 30_000,
      });
      expect(await onServerOn(admin, title)).toHaveLength(0);
      origin.holdWrites(false);
      await expect
        .poll(async () => (await onServerOn(admin, title)).length, { timeout: 15_000 })
        .toBe(1)
        .catch(async (error: unknown) => {
          // NOTE: diagnostics for #1513, which no unit test reproduces: what the proxy did with each write, and what the
          // page saw, in the failure message the reporter prints.
          const queue = await queuedWrites(page).catch(
            (reason: unknown) => `unreadable: ${String(reason)}`,
          );
          throw new Error(
            `${String(error)}\nproxy: ${origin.writes().join(" | ")}\npage (${page.url()}): ${seen.join(" | ")}\nqueue: ${queue}`,
          );
        });
      await expect(page.locator("[data-pending]", { hasText: title })).toHaveCount(0, {
        timeout: 10_000,
      });
      expect(await onServerOn(admin, title)).toHaveLength(1);
    } finally {
      origin.holdWrites(false);
      for (const id of await onServerOn(admin, title)) {
        await admin.request.delete(`/api/v1/events/${id}?scope=all`);
      }
      await context.close();
      await admin.close();
      await origin.stop();
    }
  });

  // Sent after someone else signs in, a queued write would be made as them (#219).
  test("LST-7, APP-3: a write queued by one person is never sent after another signs in on the same browser", async ({
    browser,
    baseURL,
  }) => {
    test.setTimeout(180_000);
    const title = "Someone else's write E2E";
    const adult = {
      email: `offline-owner-${String(Date.now())}@example.com`,
      password: "offline-owner-password",
    };
    const origin = await startLocalOrigin(baseURL ?? "");
    const admin = await browser.newContext({ baseURL: E2E_BASE_URL, storageState: E2E_AUTH.admin });
    const member = (await (
      await admin.request.post("/api/v1/members", {
        data: { name: "Offline Owner E2E", color: "rose", role: "adult" },
      })
    ).json()) as { id: string };
    expect(
      (await admin.request.put(`/api/v1/members/${member.id}/login`, { data: adult })).ok(),
    ).toBe(true);
    const { context, page } = await appOnLocalOrigin(browser, admin, origin);
    // NOTE: this test failed in CI now and then with the page left on /app (#289); the trail shows where it stalls.
    const trail = recordTrail(page, test.info());
    try {
      trail.mark("server unreachable");
      origin.setReachable(false);
      await expect(page.getByRole("status").filter({ hasText: /^Offline/ })).toBeVisible({
        timeout: 15_000,
      });
      await addEvent(page, title);
      await expect(page.locator("[data-pending]", { hasText: title })).toBeVisible();
      await expect.poll(() => cacheSaved(page, title)).toBe(true);

      // The admin's session goes; once the server is back, the app finds nobody signed in and goes to /login. With the
      // write waiting it's /login?unsaved=1 (#920) when the app's own check of the session gets there first, and plain
      // /login when the server's redirect does, so either passes (#1282).
      await context.clearCookies();
      trail.mark("cookies cleared, server reachable");
      origin.setReachable(true);
      await expect(page).toHaveURL(/\/login(\?unsaved=1)?$/, { timeout: 90_000 });
      // The sign-in tests may have used up the rate-limit window; it's waited out if so, and the welcome skipped.
      await signInThroughForm(page, adult);
      await expect(page.getByRole("navigation", { name: "Sections" })).toBeVisible();

      // Ten seconds is well past the queue's retries; the admin's event must never reach the server.
      for (let second = 0; second < 10; second += 1) {
        expect(await onServerOn(admin, title)).toHaveLength(0);
        await page.waitForTimeout(1000);
      }
      await expect(page.locator("[data-pending]", { hasText: title })).toHaveCount(0);
    } catch (error) {
      await trail.report();
      throw error;
    } finally {
      for (const id of await onServerOn(admin, title)) {
        await admin.request.delete(`/api/v1/events/${id}?scope=all`);
      }
      await admin.request.patch(`/api/v1/members/${member.id}`, { data: { active: false } });
      await context.close();
      await admin.close();
      await origin.stop();
    }
  });
});
