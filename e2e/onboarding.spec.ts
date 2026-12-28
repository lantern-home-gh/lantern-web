// onboarding.spec.ts: a person's first run on the runtime image: the welcome on their home screen, and the Getting
// started card under it.

// The phone dialog its phone step opens, a step ticking from what the person does, with its toast, and Hide with its
// Undo.

// The welcome: Escape keeping the card, Skip keeping everything away, More bringing it back, the contributor's
// one-button welcome, and a phone's drawer. The card: a step ticking from what the person does, and Hide with its Undo.
// The E2E household's people already have their first runs behind them, so each test gives a new member a login, and
// the card's test sets its stage through the API from the new person's own context.

import { AxeBuilder } from "@axe-core/playwright";
import {
  expect,
  test,
  type Browser,
  type BrowserContext,
  type Page,
  type ViewportSize,
} from "@playwright/test";
import { AXE } from "./a11y-mode.ts";
import { E2E_BASE_URL } from "./display.ts";
import { E2E_AUTH, E2E_SETUP } from "./household.ts";

/**
 * Signs a person in from a page's own context, waiting out the sign-in rate limit when a test before signed people in
 * moments ago.
 *
 * NOTE: Better Auth allows a few sign-ins per address in ten seconds, and every E2E sign-in comes from the test
 * container's address; this file signs a new person in per test, so a run of them back to back is answered 429, with
 * the seconds to wait in `X-Retry-After` (#1508).
 *
 * @param page - The page whose context gets the session.
 * @param email - The login's email.
 * @param password - Its password.
 * @param tries - Sign-ins left before giving up.
 * @returns The sign-in's status, 200 once it went through.
 */
async function signInWaiting(
  page: Page,
  email: string,
  password: string,
  tries = 4,
): Promise<number> {
  const { origin } = new URL(E2E_BASE_URL);
  const answer = await page.request.post("/api/auth/sign-in/email", {
    data: { email, password },
    headers: { origin },
  });
  if (answer.status() !== 429 || tries <= 1) return answer.status();
  const seconds = Number(answer.headers()["x-retry-after"] ?? "10");
  await page.waitForTimeout((Number.isFinite(seconds) ? seconds + 1 : 11) * 1000);
  return signInWaiting(page, email, password, tries - 1);
}

/**
 * Waits for the response to the stage write a press sends, so a reload can't cut it off.
 *
 * @param page - The page about to send it.
 * @returns Resolves with the response.
 */
function stageWritten(page: Page) {
  return page.waitForResponse(
    (response) =>
      response.request().method() === "PUT" && response.url().endsWith("/api/v1/me/onboarding"),
  );
}

/**
 * Fails on any WCAG 2.2 AA violation in what a page shows, once its fonts have loaded and its short transitions ended,
 * when the run checks accessibility.
 *
 * NOTE: a screen or a dialog fades in as it opens, and axe reading it midway sees faded text (#888); this waits for what
 * ends within a second, as accessibility.spec.ts does.
 *
 * @param page - The page.
 * @param include - A selector for the part to check; the whole page without one.
 */
async function expectAccessible(page: Page, include?: string): Promise<void> {
  // Accessibility runs only when asked (E2E_A11Y=1), never in CI.
  if (!AXE) return;
  await page.evaluate("document.fonts.ready");
  await page.evaluate(`Promise.all(
    document
      .getAnimations()
      .filter((animation) => animation.playState === "running" && animation.effect?.getComputedTiming().endTime <= 1000)
      .map((animation) => animation.finished.catch(() => null)),
  ).then(() => true)`);
  const builder = new AxeBuilder({ page }).withTags([
    "wcag2a",
    "wcag2aa",
    "wcag21a",
    "wcag21aa",
    "wcag22aa",
  ]);
  const axe = await (include === undefined ? builder : builder.include(include)).analyze();
  expect(
    axe.violations.flatMap((violation) =>
      violation.nodes.map(
        (node) => `${violation.id} ${node.target.join(" ")}: ${node.failureSummary ?? ""}`,
      ),
    ),
  ).toEqual([]);
}

/** A member the admin added with a login, signed in on a browser context of their own. */
interface NewPerson {
  readonly id: string;
  readonly context: BrowserContext;
  readonly page: Page;
}

/**
 * Adds a member with a login, as Settings → Family does, and signs them in through the API on a context of their own,
 * as the config's own state is: the HTTPS notice acknowledged, and nobody else signed in. NOTE: a context of its own,
 * since a sign-in ends the session the browser already had (#912), and the admin's is shared by every later test.
 *
 * @param browser - The browser.
 * @param admin - The admin's context, which adds the member.
 * @param person - Who they are.
 * @param person.name - Their name.
 * @param person.role - Their role.
 * @param viewport - The new context's window, a desktop's by default.
 * @returns The member's id, and their signed-in context and page.
 */
async function newPerson(
  browser: Browser,
  admin: BrowserContext,
  person: { readonly name: string; readonly role: "adult" | "child" | "contributor" },
  viewport: ViewportSize = { width: 1440, height: 900 },
): Promise<NewPerson> {
  const added = await admin.request.post("/api/v1/members", {
    data: { name: person.name, color: "lavender", role: person.role },
  });
  expect(added.status()).toBe(201);
  const { id } = (await added.json()) as { id: string };
  // Unique per run, so a rerun against the same stack finds the address free.
  const email = `welcome-${String(Date.now())}-${person.role}@example.com`;
  const password = "welcome-e2e-passphrase";
  const given = await admin.request.put(`/api/v1/members/${id}/login`, {
    data: { email, password },
  });
  expect(given.status(), await given.text()).toBe(200);
  const { origin } = new URL(E2E_BASE_URL);
  const context = await browser.newContext({
    baseURL: E2E_BASE_URL,
    viewport,
    storageState: {
      cookies: [],
      origins: [
        { origin, localStorage: [{ name: "lantern.insecure-context-acknowledged", value: "1" }] },
      ],
    },
  });
  const page = await context.newPage();
  expect(await signInWaiting(page, email, password)).toBe(200);
  return { id, context, page };
}

/**
 * Reloads the page and waits for its own `/me` from the server, which the welcome and the card wait for, so one still
 * to come can't slip past a check that it's absent. Watched for only from the new document's commit: a write's refetch
 * of `/me` on the old page mustn't count. The app reads `/me` only once its scripts run, after the commit.
 *
 * @param page - The page.
 */
async function reloadWithFreshMe(page: Page): Promise<void> {
  await page.reload({ waitUntil: "commit" });
  const meRead = await page.waitForResponse(
    (response) =>
      response.request().method() === "GET" && new URL(response.url()).pathname === "/api/v1/me",
  );
  expect(meRead.status()).toBe(200);
}

test("SET-6: a new adult is welcomed on Home, and Escape keeps the Getting started card, with the focus on it", async ({
  browser,
}) => {
  const admin = await browser.newContext({ baseURL: E2E_BASE_URL, storageState: E2E_AUTH.admin });
  const { id, context, page } = await newPerson(browser, admin, {
    name: "Ana E2E",
    role: "adult",
  });
  try {
    await page.goto("/app");
    const welcome = page.getByRole("dialog", { name: "Welcome to Lantern, Ana E2E" });
    await expect(welcome).toBeVisible();
    await expect(welcome).toContainText(`This is ${E2E_SETUP.household.name}'s Lantern`);
    await expect(welcome).toContainText("Everything is in the list on the left.");
    await expect(welcome).toContainText("Skip hides the first steps too.");
    await expect(welcome.getByRole("button", { name: "Get started" })).toBeFocused();
    await expect(welcome.getByRole("button", { name: "Skip" })).toBeVisible();
    await expectAccessible(page);

    // Closing it doesn't refuse the first steps: the card shows, and its heading takes the focus once its steps load.
    const written = stageWritten(page);
    await page.keyboard.press("Escape");
    await expect(welcome).toBeHidden();
    const card = page.getByRole("region", { name: "Getting started" });
    await expect(card.getByRole("heading", { name: "Getting started" })).toBeFocused();
    expect((await written).status()).toBe(200);

    // The card stays after a reload, and the welcome doesn't come back.
    await reloadWithFreshMe(page);
    await expect(card).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveCount(0);
  } finally {
    await context.close();
    await admin.request.delete(`/api/v1/members/${id}`);
    await admin.close();
  }
});

test("SET-6: Skip keeps the welcome and the card away after a reload, and More → Getting started brings them back", async ({
  browser,
}) => {
  const admin = await browser.newContext({ baseURL: E2E_BASE_URL, storageState: E2E_AUTH.admin });
  const { id, context, page } = await newPerson(browser, admin, {
    name: "Ben E2E",
    role: "adult",
  });
  try {
    await page.goto("/app");
    const welcome = page.getByRole("dialog", { name: "Welcome to Lantern, Ben E2E" });
    await expect(welcome).toBeVisible();
    let written = stageWritten(page);
    await welcome.getByRole("button", { name: "Skip" }).click();
    await expect(welcome).toBeHidden();
    // The toast says where it comes back from, and the focus goes to the screen's heading, the card being gone too.
    await expect(
      page.getByText("Getting started is hidden. You can bring it back from More."),
    ).toBeVisible();
    await expect(page.getByRole("heading", { level: 1 })).toBeFocused();
    const card = page.getByRole("region", { name: "Getting started" });
    await expect(card).toHaveCount(0);
    expect((await written).status()).toBe(200);

    await reloadWithFreshMe(page);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(card).toHaveCount(0);

    // More's row brings the welcome back on Home, as the first time; Get started then leads to the card.
    await page.goto("/app/more");
    written = stageWritten(page);
    await page
      .getByRole("button", {
        name: /^Getting started\b.*See the welcome and your first steps again/,
      })
      .click();
    await expect(page).toHaveURL(/\/app$/);
    await expect(welcome).toBeVisible();
    expect((await written).status()).toBe(200);
    written = stageWritten(page);
    await welcome.getByRole("button", { name: "Get started" }).click();
    await expect(welcome).toBeHidden();
    await expect(card.getByRole("heading", { name: "Getting started" })).toBeFocused();
    expect((await written).status()).toBe(200);
  } finally {
    await context.close();
    await admin.request.delete(`/api/v1/members/${id}`);
    await admin.close();
  }
});

test("APP-5, SET-6: the contributor's welcome opens on Photos with one button, and More can bring it back", async ({
  browser,
}) => {
  const admin = await browser.newContext({ baseURL: E2E_BASE_URL, storageState: E2E_AUTH.admin });
  const { id, context, page } = await newPerson(browser, admin, {
    name: "Gran Welcome E2E",
    role: "contributor",
  });
  try {
    await page.goto("/app");
    await expect(page).toHaveURL(/\/app\/photos$/);
    const welcome = page.getByRole("dialog", { name: "Welcome, Gran Welcome E2E" });
    await expect(welcome).toBeVisible();
    await expect(welcome).toContainText(
      `${E2E_SETUP.household.name} shares their photos with you here.`,
    );
    await expect(welcome.getByRole("button")).toHaveText(["See the photos"]);
    await expect(welcome.getByRole("button", { name: "See the photos" })).toBeFocused();
    await expectAccessible(page);

    const written = stageWritten(page);
    await welcome.getByRole("button", { name: "See the photos" }).click();
    await expect(welcome).toBeHidden();
    await expect(page.getByRole("heading", { name: "Photos", level: 1 })).toBeFocused();
    expect((await written).status()).toBe(200);

    await reloadWithFreshMe(page);
    await expect(page.getByRole("heading", { name: "Photos", level: 1 })).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveCount(0);

    // More is theirs (#1318), with Welcome in place of Getting started.
    await page.goto("/app/more");
    await expect(
      page.getByRole("button", { name: /^Welcome\b.*See the welcome again/ }),
    ).toBeVisible();
    await expect(page.getByRole("button", { name: /^Getting started/ })).toHaveCount(0);
  } finally {
    await context.close();
    await admin.request.delete(`/api/v1/members/${id}`);
    await admin.close();
  }
});

test("SET-6: on a phone the welcome is a drawer, in a child's words", async ({ browser }) => {
  const admin = await browser.newContext({ baseURL: E2E_BASE_URL, storageState: E2E_AUTH.admin });
  const { id, context, page } = await newPerson(
    browser,
    admin,
    { name: "Kip E2E", role: "child" },
    { width: 390, height: 844 },
  );
  try {
    await page.goto("/app");
    const welcome = page.getByRole("dialog", { name: "Hi, Kip E2E!" });
    await expect(welcome).toBeVisible();
    await expect(page.locator('[data-slot="drawer-popup"]')).toBeVisible();
    await expect(welcome).toContainText("Everything is behind the menu button at the top left.");
    await expect(welcome.getByRole("button", { name: "Let's go" })).toBeFocused();
    await expectAccessible(page);

    const written = stageWritten(page);
    await welcome.getByRole("button", { name: "Let's go" }).click();
    await expect(welcome).toBeHidden();
    await expect(page.getByRole("region", { name: "Getting started" })).toBeVisible();
    expect((await written).status()).toBe(200);
  } finally {
    await context.close();
    await admin.request.delete(`/api/v1/members/${id}`);
    await admin.close();
  }
});

test("SET-7: a new adult's Getting started card opens the phone dialog, ticks a step they do, and hides with an Undo", async ({
  browser,
}) => {
  const admin = await browser.newContext({ baseURL: E2E_BASE_URL, storageState: E2E_AUTH.admin });
  const added = await admin.request.post("/api/v1/members", {
    data: { name: "Sam E2E", color: "lavender", role: "adult" },
  });
  expect(added.status()).toBe(201);
  const { id } = (await added.json()) as { id: string };
  const email = "sam-onboarding-e2e@example.com";
  const password = "sam-onboarding-passphrase";
  const given = await admin.request.put(`/api/v1/members/${id}/login`, {
    data: { email, password },
  });
  expect(given.status(), await given.text()).toBe(200);

  const { origin } = new URL(E2E_BASE_URL);
  // As the config's own state: the HTTPS notice acknowledged, and nobody signed in.
  const context = await browser.newContext({
    baseURL: E2E_BASE_URL,
    viewport: { width: 1280, height: 900 },
    storageState: {
      cookies: [],
      origins: [
        { origin, localStorage: [{ name: "lantern.insecure-context-acknowledged", value: "1" }] },
      ],
    },
  });
  try {
    const page = await context.newPage();
    expect(await signInWaiting(page, email, password)).toBe(200);
    const staged = await page.request.put("/api/v1/me/onboarding", {
      data: { stage: "checklist" },
    });
    expect(staged.status(), await staged.text()).toBe(200);

    // An adult's three steps, none done yet.
    await page.goto("/app");
    const card = page.getByRole("region", { name: "Getting started" });
    await expect(card).toBeVisible();
    await expect(card.getByText("0 of 3 done")).toBeVisible();
    // Links, but for the phone step's, which from md up is a button that opens the phone dialog.
    const rows = card.getByRole("navigation", { name: "Getting started" }).locator("a, button");
    await expect(rows).toHaveCount(3);
    await expect(rows.nth(0)).toHaveAccessibleName(/^Choose your own password\b.*\bTo do$/);
    await expect(rows.nth(1)).toHaveAccessibleName(/^Get Lantern on your phone\b.*\bTo do$/);
    const feedRow = rows.nth(2);
    await expect(feedRow).toHaveAccessibleName(
      /^Put the family calendar on your phone\b.*\bTo do$/,
    );

    await expectAccessible(page, 'section[aria-label="Getting started"]');

    // The phone row opens the dialog with the code to scan, and Escape gives the focus back to the row.
    const phoneRow = card.getByRole("button", { name: /^Get Lantern on your phone\b.*\bTo do$/ });
    await phoneRow.click();
    const phoneDialog = page.getByRole("dialog", { name: "Get Lantern on your phone" });
    await expect(phoneDialog).toBeVisible();
    await expect(
      phoneDialog.getByRole("img", { name: "Opens Lantern on your phone" }),
    ).toBeVisible();
    await expect(phoneDialog.getByText(`Address: ${origin}/app`, { exact: true })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(phoneDialog).toBeHidden();
    await expect(phoneRow).toBeFocused();

    // The feed step opens the feed editor; making one ticks it, worked out by the server, once Home is back.
    await feedRow.click();
    await expect(page).toHaveURL(/\/app\/feeds\/new$/);
    await page.getByLabel("Name").fill("Onboarding E2E");
    await page.getByRole("button", { name: "Make the feed" }).click();
    const link = page.getByRole("region", { name: "Your feed's link" });
    await expect(link).toBeVisible();
    await link.getByRole("button", { name: "Done" }).click();
    await page
      .getByRole("navigation", { name: "Sections" })
      .getByRole("link", { name: "Home", exact: true })
      .click();
    await expect(card.getByText("1 of 3 done")).toBeVisible();
    await expect(feedRow).toHaveAccessibleName(/^Put the family calendar on your phone\b.*\bDone$/);
    // Ticked during this page load, so it toasts.
    await expect(
      page.getByText("Done: Put the family calendar on your phone", { exact: true }),
    ).toBeVisible();
    await expect(page.getByText("1 of 3 first steps done", { exact: true })).toBeVisible();

    // Hide takes the card away and leaves the focus on Home's heading; its toast's Undo brings the card back.
    let written = stageWritten(page);
    await card.getByRole("button", { name: "Hide Getting started" }).click();
    await expect(card).toBeHidden();
    await expect(page.getByRole("heading", { level: 1 })).toBeFocused();
    expect((await written).status()).toBe(200);
    written = stageWritten(page);
    await page.getByRole("button", { name: "Undo" }).click();
    await expect(card).toBeVisible();
    expect((await written).status()).toBe(200);

    // Hidden again, it stays hidden after a reload: the stage is on the server.
    written = stageWritten(page);
    await card.getByRole("button", { name: "Hide Getting started" }).click();
    await expect(card).toBeHidden();
    expect((await written).status()).toBe(200);
    // Checked once the reloaded page's own `/me` has come from the server, so a card still to come can't slip past.
    await reloadWithFreshMe(page);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(card).toHaveCount(0);
  } finally {
    // Every feed is the household's, so this one goes, leaving the feeds page as the other tests expect it.
    const listed = await admin.request.get("/api/v1/calendar-feeds");
    const feeds = listed.ok() ? ((await listed.json()) as { id: string; name: string }[]) : [];
    for (const feed of feeds.filter((f) => f.name === "Onboarding E2E")) {
      await admin.request.delete(`/api/v1/calendar-feeds/${feed.id}`);
    }
    await context.close();
    await admin.request.delete(`/api/v1/members/${id}`);
    await admin.close();
  }
});
