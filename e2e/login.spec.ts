// login.spec.ts: signing in on the runtime image: /login shows the form, a wrong password gets a message and no session
// cookie, and the admin signs in.

// The admin that setup created gets a host-only HttpOnly session cookie and reaches the app.

import { expect, test } from "@playwright/test";
import { E2E_ADMIN } from "./household.ts";

test.describe("APP-1: sign-in", () => {
  test("refuses a wrong password with a message and sets no session cookie", async ({
    page,
    context,
  }) => {
    await page.goto("/login");
    await expect(page.getByRole("heading", { name: "Welcome home", level: 1 })).toBeVisible();

    await page.getByLabel("Email").fill("nobody@example.com");
    await page.getByLabel("Password").fill("not the password");
    await page.getByRole("button", { name: "Sign in" }).click();

    // Scoped to the form: Next.js's route announcer is an alert too.
    await expect(page.locator("form").getByRole("alert")).toHaveText(
      "That email and password don't match.",
    );
    const cookies = await context.cookies();
    expect(cookies.filter((cookie) => cookie.name.includes("session_token"))).toEqual([]);
  });

  test("signs the setup admin in and opens the app", async ({ page, context }) => {
    await page.goto("/login");
    await page.getByLabel("Email").fill(E2E_ADMIN.email);
    await page.getByLabel("Password").fill(E2E_ADMIN.password);
    await page.getByRole("button", { name: "Sign in" }).click();

    await expect(page).toHaveURL(/\/app$/);
    const session = (await context.cookies()).find((cookie) =>
      cookie.name.includes("session_token"),
    );
    expect(session).toMatchObject({
      name: "lantern.session_token",
      httpOnly: true,
      sameSite: "Lax",
    });

    const me = await page.request.get("/api/v1/me");
    expect(me.status()).toBe(200);
    expect(await me.json()).toMatchObject({
      user: { email: E2E_ADMIN.email, name: E2E_ADMIN.name },
      member: { name: E2E_ADMIN.name, role: "admin", color: "coral" },
    });
  });
});
