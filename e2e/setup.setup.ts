// setup.setup.ts: setup end to end, and the setup the other tests depend on, run as Playwright's `setup` project before
// the rest.

// From an empty database, a person is sent to /setup, enters the token, walks through every step (each checked with
// axe when the run is asked to, e2e/a11y-mode.ts), lands signed in on /app, where the welcome greets them, and skips it; the admin's signed-in state is saved for
// the other tests (E2E_AUTH), the skip kept on the server so the welcome never opens for them. Against a stack that is
// already set up it only signs in and saves.

import { writeFile } from "node:fs/promises";
import { AxeBuilder } from "@axe-core/playwright";
import { expect, request as requests, test as setup, type Page } from "@playwright/test";
import { AXE } from "./a11y-mode.ts";
import { E2E_ADMIN, E2E_AUTH, E2E_SETUP, finishOnboarding } from "./household.ts";

/**
 * Fails on any WCAG 2.2 AA violation on the current screen, naming the nodes, when the run checks accessibility.
 *
 * @param page - The page, on the step to check.
 * @param step - For the failure message.
 */
async function expectAccessible(page: Page, step: string): Promise<void> {
  // Accessibility runs only when asked (E2E_A11Y=1), never in CI.
  if (!AXE) return;
  // NOTE: a dialog fades in as it opens, and axe reading it midway sees faded text (#888); wait for what ends within a
  // second, as accessibility.spec.ts does.
  await page.evaluate(`Promise.all(
    document
      .getAnimations()
      .filter((animation) => animation.playState === "running" && animation.effect?.getComputedTiming().endTime <= 1000)
      .map((animation) => animation.finished.catch(() => null)),
  ).then(() => true)`);
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(
    results.violations.flatMap((violation) =>
      violation.nodes.map(
        (node) => `${step}: ${violation.id} ${node.target.join(" ")}: ${node.failureSummary ?? ""}`,
      ),
    ),
  ).toEqual([]);
}

/**
 * Saves the browser's signed-in state for the other tests, then signs in once more through the API and saves that
 * second session separately, for the test that signs out. Both sign-ins happen here, long before any test that
 * exercises the sign-in form, because Better Auth allows only three attempts per ten seconds per client address.
 *
 * @param page - A page whose context is signed in as the admin.
 */
async function saveSignedInStates(page: Page): Promise<void> {
  await page.context().storageState({ path: E2E_AUTH.admin });
  // A request context of its own, with no cookies: from the page's context, the sign-in would carry the session just
  // saved, and a sign-in ends the browser's earlier session (#910). The saved state keeps the page's localStorage
  // (the HTTPS notice acknowledged) with the new session's cookie.
  const { origin } = new URL(page.url());
  const second = await requests.newContext({ baseURL: origin });
  try {
    const response = await second.post("/api/auth/sign-in/email", {
      data: { email: E2E_ADMIN.email, password: E2E_ADMIN.password },
      headers: { origin },
    });
    expect(response.status()).toBe(200);
    const { cookies } = await second.storageState();
    const { origins } = await page.context().storageState();
    await writeFile(E2E_AUTH.adminDisposable, JSON.stringify({ cookies, origins }));
  } finally {
    await second.dispose();
  }
}

setup("a fresh installation is set up through the wizard", async ({ page, request }) => {
  const status = (await (await request.get("/api/v1/setup/status")).json()) as {
    complete: boolean;
  };
  if (status.complete) {
    // Already set up (a rerun against the same stack): only the signed-in states are needed.
    await page.goto("/login");
    await page.getByLabel("Email").fill(E2E_ADMIN.email);
    await page.getByLabel("Password").fill(E2E_ADMIN.password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page).toHaveURL(/\/app$/);
    // Skipped on the first run already; again here in case that run stopped before it.
    await finishOnboarding(page.request);
    await saveSignedInStates(page);
    return;
  }
  const token = process.env.E2E_SETUP_TOKEN;
  if (token === undefined || token === "") {
    throw new Error(
      "E2E_SETUP_TOKEN is not set: the test stack must give the app and the tests the same token.",
    );
  }

  // SET-1: the location step is skipped below, so neither Lantern's place search nor Open-Meteo is ever asked.
  const geocoding: string[] = [];
  page.on("request", (sent) => {
    if (/\/api\/v1\/places|open-meteo/.test(sent.url())) geocoding.push(sent.url());
  });

  // SET-1: every page redirects to /setup until a household exists. Under a dark OS the wizard is dark: its first render
  // matches the server's, so React keeps the theme set before paint (#338). The rest of the walk runs in light.
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/app");
  await expect(page).toHaveURL(/\/setup$/);
  await expect(page.getByRole("heading", { name: "Set up Lantern", level: 1 })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Your household", level: 2 })).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.emulateMedia({ colorScheme: "light" });
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");

  // Step 1: a blank token is caught at once, and a wrong one by the server's check when Next is pressed, so the wizard
  // stays on this step (#1278).
  await page.getByRole("button", { name: "Next" }).click();
  await expect(page.getByText("Required.").first()).toBeVisible();
  await page.getByLabel("Setup token").fill(`${token}-wrong`);
  await page.getByLabel("Household name").fill(E2E_SETUP.household.name);
  await page.getByLabel("Time zone").selectOption(E2E_SETUP.household.timezone);
  await page.getByLabel("Language and region").fill(E2E_SETUP.household.locale);
  await page
    .getByRole("group", { name: "Week starts on" })
    .getByRole("button", { name: "Monday" })
    .click();
  await page.getByRole("button", { name: "Next" }).click();
  await expect(page.getByText("That setup token is wrong.")).toBeVisible();
  await page.getByLabel("Setup token").fill(token);
  await expectAccessible(page, "household");
  await page.getByRole("button", { name: "Next" }).click();

  // Step 2: location, skipped. Nothing is sent anywhere.
  await expect(page.getByRole("heading", { name: "Where you are", level: 2 })).toBeVisible();
  await expectAccessible(page, "location");
  await expect(page.getByRole("button", { name: "Search", exact: true })).toBeDisabled();
  await page.getByRole("button", { name: "Skip" }).click();

  // Step 3: the admin.
  await expect(page.getByRole("heading", { name: "You", level: 2 })).toBeVisible();
  await page.getByLabel("Name", { exact: true }).fill(E2E_ADMIN.name);
  await page.getByRole("radio", { name: "Coral" }).check();
  await page.getByLabel("Emoji avatar").fill(E2E_SETUP.admin.avatarEmoji);
  await page.getByLabel("Email").fill(E2E_ADMIN.email);
  await page.getByLabel("Password").fill(E2E_ADMIN.password);
  await page.getByLabel("PIN").fill(E2E_ADMIN.pin);
  await expectAccessible(page, "admin");
  await page.getByRole("button", { name: "Next" }).click();

  // Step 4: two more members.
  await expect(page.getByRole("heading", { name: "Your family", level: 2 })).toBeVisible();
  for (const [index, member] of E2E_SETUP.members.entries()) {
    const number = String(index + 1);
    await page.getByRole("button", { name: "Add a family member" }).click();
    const section = page.getByRole("region", { name: `Member ${number}` });
    await section.getByLabel(`Name (member ${number})`).fill(member.name);
    await section.getByRole("radio", { name: member.color, exact: false }).check();
    if ("avatarEmoji" in member) {
      await section.getByLabel(`Emoji avatar (member ${number})`).fill(member.avatarEmoji);
    }
    if ("birthday" in member) {
      await section.getByLabel(`Birthday (member ${number})`).fill(member.birthday);
    }
    await section
      .getByRole("group", { name: `Role (member ${number})` })
      .getByRole("button", { name: member.role, exact: false })
      .click();
  }
  await expectAccessible(page, "members");
  await page.getByRole("button", { name: "Next" }).click();

  // Step 5: review, then create. The response signs the admin in.
  await expect(page.getByRole("heading", { name: "Check everything", level: 2 })).toBeVisible();
  await expect(page.getByText(E2E_SETUP.household.name)).toBeVisible();
  await expect(page.getByRole("definition").filter({ hasText: "Monday" })).toBeVisible();
  await expect(page.getByText("Kit")).toBeVisible();
  await expectAccessible(page, "review");
  await page.getByRole("button", { name: "Create household" }).click();

  await expect(page.getByRole("heading", { name: "Lantern is ready", level: 2 })).toBeVisible();
  await expectAccessible(page, "done");
  await page.getByRole("link", { name: "Open Lantern" }).click();
  await expect(page).toHaveURL(/\/app$/);
  expect(geocoding).toEqual([]);

  // SET-6: the new admin is welcomed on Home, and skips it. The skip is kept on the server, so the welcome never opens
  // for the saved admin in the other tests.
  const welcome = page.getByRole("dialog", { name: `Welcome to Lantern, ${E2E_ADMIN.name}` });
  await expect(welcome).toBeVisible();
  await expect(welcome.getByRole("button", { name: "Get started" })).toBeFocused();
  await expectAccessible(page, "welcome");
  const skipped = page.waitForResponse(
    (response) =>
      response.request().method() === "PUT" && response.url().endsWith("/api/v1/me/onboarding"),
  );
  await welcome.getByRole("button", { name: "Skip" }).click();
  await expect(welcome).toBeHidden();
  expect((await skipped).status()).toBe(200);

  const me = await page.request.get("/api/v1/me");
  expect(me.status()).toBe(200);
  expect(await me.json()).toMatchObject({
    user: { email: E2E_ADMIN.email },
    member: { name: E2E_ADMIN.name, role: "admin", color: "coral" },
  });
  // DSP-1: a new household has no displays, so Displays opens on the call to add one.
  await page.goto("/app/displays");
  await expect(page.getByRole("heading", { name: "Add a display or kiosk" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Pair a display" })).toHaveCount(1);
  await saveSignedInStates(page);
});
