// household.ts: the household the E2E stack is set up with (setup.setup.ts), the admin the sign-in tests use, and how a
// test signs in a login it made. Test-only values; the stack is never exposed.

import { expect, type APIRequestContext, type Page } from "@playwright/test";

/** The first admin, created by setup. */
export const E2E_ADMIN = {
  name: "Jo Doe",
  email: "jo@example.com",
  password: "e2e-admin-password",
  pin: "2468",
} as const;

/** What setup.setup.ts types into the wizard. */
export const E2E_SETUP = {
  household: { name: "The Does", timezone: "Europe/London", locale: "en-GB", weekStart: 1 },
  admin: {
    name: E2E_ADMIN.name,
    color: "coral",
    avatarEmoji: "🦊",
    email: E2E_ADMIN.email,
    password: E2E_ADMIN.password,
    pin: E2E_ADMIN.pin,
  },
  members: [
    { name: "Sam", color: "mint", role: "adult" },
    { name: "Kit", color: "sky", role: "child", birthday: "2018-02-28", avatarEmoji: "🐸" },
  ],
} as const;

/** Where the setup project saves signed-in browser states for the other tests (docs/workspace.md). */
/**
 * A day in the household's own calendar, as `YYYY-MM-DD`: today there, or a number of days after it. The household's
 * screens show its days in its zone, so a date taken from UTC is a day behind for an hour each night while the UK is
 * on summer time (#305).
 *
 * @param offsetDays - Days after today.
 * @returns The date.
 */
export function householdDay(offsetDays = 0): string {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: E2E_SETUP.household.timezone }).format(
    new Date(),
  );
  return new Date(Date.parse(`${today}T00:00:00Z`) + offsetDays * 24 * 3600 * 1000)
    .toISOString()
    .slice(0, 10);
}

/**
 * The saved signed-in states, for `test.use({ storageState })` or a context's own `storageState`. NOTE: a context or
 * request context a test makes takes its file's `use` options, `storageState` included, unless the call sets them, so one
 * meant to be signed out or to sign someone in must set its own state, or a sign-in there ends the admin's shared session
 * for every later test (#1092).
 */
export const E2E_AUTH = {
  /** The admin, signed in; shared by every test that needs a session and must not be signed out. */
  admin: "e2e/.auth/admin.json",
  /** The admin in a second session, for the test that signs out. */
  adminDisposable: "e2e/.auth/admin-disposable.json",
} as const;

/**
 * Ends a login's first run on the server (SET-6), so the welcome, which opens by itself on a new login's home screen and
 * hides the page behind it, stays away: for a test that signs a login it made in through the API and then uses the app.
 *
 * Side effects: `PUT /api/v1/me/onboarding` as that login.
 *
 * @param request - The signed-in login's own request context, such as its page's `request`.
 */
export async function finishOnboarding(request: APIRequestContext): Promise<void> {
  const finished = await request.put("/api/v1/me/onboarding", { data: { stage: "done" } });
  expect(finished.status(), await finished.text()).toBe(200);
}

/**
 * Signs a login in through the form on the page, which must already show /login, and skips the welcome that a new login
 * meets on its home screen (SET-6). Better Auth allows three sign-ins per ten seconds for the whole stack, and the
 * sign-in tests may have used the window up, so a refusal is waited out, up to twice.
 *
 * The welcome opens only after the app's own reads, so whether to expect it is asked of the server once the app has
 * loaded, rather than raced against the page; a login that has already finished its first run (a rerun against the same
 * stack) goes straight on.
 *
 * Side effects: signs the login in, and skips the welcome, writing its stage `done`.
 *
 * @param page - The page, on /login.
 * @param login - The login's email and password.
 * @param login.email - Its email.
 * @param login.password - Its password.
 */
export async function signInThroughForm(
  page: Page,
  login: { readonly email: string; readonly password: string },
): Promise<void> {
  await page.getByLabel("Email").fill(login.email);
  await page.getByLabel("Password").fill(login.password);
  const limited = page.locator("form").getByRole("alert").filter({ hasText: "Too many attempts" });
  // The shell by its CSS, not its role: the welcome hides the page's roles from the accessibility tree while it's open.
  const app = page.locator("[data-app-shell]");
  for (let attempt = 0; attempt < 3; attempt += 1) {
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(app.or(limited)).toBeVisible();
    if (await app.isVisible()) break;
    await page.waitForTimeout(11_000);
  }
  await expect(app).toBeVisible();
  const me = await page.request.get(new URL("/api/v1/me", page.url()).toString());
  expect(me.status()).toBe(200);
  const { onboarding } = (await me.json()) as { onboarding: string | null };
  if (onboarding !== "welcome") return;
  const welcome = page.getByRole("dialog");
  await expect(welcome).toBeVisible();
  await welcome.getByRole("button", { name: "Skip" }).click();
  await expect(welcome).toBeHidden();
}
