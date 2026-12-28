// budget.spec.ts: the budget on the runtime image: an admin turns it on, plans a category, adds a cost split with Sam,
// sees their own share and Sam's balance, and settles up; a child has no Budget at all.

// The budget is switched off again at the end, so the specs after this one see the sidebar they expect.

import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { E2E_BASE_URL } from "./display.ts";
import { E2E_AUTH, householdDay, signInThroughForm } from "./household.ts";

test.use({ storageState: E2E_AUTH.admin, viewport: { width: 1440, height: 900 } });

const PAYEE = "Market E2E";

/**
 * Turns the household's budget on or off in Settings → Household, as an admin does.
 *
 * @param page - The admin's page.
 * @param on - Whether it ends up on.
 */
async function setBudget(page: Page, on: boolean): Promise<void> {
  await page.goto("/app/more/settings/household");
  const toggle = page.getByRole("switch", { name: "Budget" });
  if ((await toggle.isChecked()) !== on) await toggle.click();
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Saved.")).toBeVisible();
}

/**
 * Deletes what an earlier attempt of this test left: its transactions this month and the repayments behind its balance.
 *
 * @param request - The admin's request context.
 */
async function cleanUp(request: APIRequestContext): Promise<void> {
  const budgets = await request.get("/api/v1/budgets");
  if (!budgets.ok()) return;
  const own = ((await budgets.json()) as { budgets: { id: string; mine: boolean }[] }).budgets.find(
    (budget) => budget.mine,
  );
  if (own === undefined) return;
  const month = householdDay().slice(0, 7);
  const entries = await request.get(
    `/api/v1/budgets/${own.id}/entries?month=${month}&q=${encodeURIComponent(PAYEE)}`,
  );
  for (const entry of ((await entries.json()) as { entries: { id: string }[] }).entries) {
    await request.delete(`/api/v1/budget/entries/${entry.id}`);
  }
  const balances = await request.get("/api/v1/budget/balances");
  for (const balance of (
    (await balances.json()) as {
      balances: { items: { kind: string; id: string }[] }[];
    }
  ).balances) {
    for (const item of balance.items.filter((candidate) => candidate.kind === "settlement")) {
      await request.delete(`/api/v1/budget/settlements/${item.id}`);
    }
  }
}

test("BUD-1 to BUD-5: plan, split a cost with another adult, see the balance, and settle up", async ({
  page,
}) => {
  await setBudget(page, true);
  try {
    await cleanUp(page.request);

    // A category planned every month, saved as the field is left (BUD-2).
    // Setup shows only the categories in use until Show N more (#1724), and categories have icons rather than emoji in
    // their names (#1820).
    await page.goto("/app/budget/plan");
    const showAll = page.getByRole("button", { name: /^Show \d+ more categor/ });
    const planned = page.getByLabel("Groceries, planned every month", { exact: true });
    // Once the plan has loaded, one or the other shows.
    await expect(planned.or(showAll).first()).toBeVisible();
    if (await showAll.isVisible()) await showAll.click();
    await planned.fill("450");
    const saved = page.waitForResponse(
      (response) => response.url().includes("/plan/") && response.request().method() === "PUT",
    );
    await planned.press("Tab");
    expect((await saved).status()).toBe(200);

    // A £200 bill split equally with Sam (BUD-3, BUD-4).
    // The Transactions page's Add a transaction opens the whole editor (#2035).
    await page.goto("/app/budget/transactions");
    await page.getByRole("button", { name: "Add a transaction", exact: true }).click();
    const editor = page.getByRole("dialog", { name: "Add a transaction" });
    await editor.getByRole("textbox", { name: "Amount" }).fill("200");
    await editor.getByRole("textbox", { name: "Payee" }).fill(PAYEE);
    await editor
      .getByLabel("Category", { exact: true })
      .selectOption({ label: "Groceries · spending" });
    await editor.getByRole("button", { name: "Sam", exact: true }).click();
    const added = page.waitForResponse(
      (response) =>
        response.url().endsWith("/api/v1/budget/entries") && response.request().method() === "POST",
    );
    await editor.getByRole("button", { name: "Save" }).click();
    expect((await added).status()).toBe(201);
    await expect(editor).toBeHidden();

    // Jo's own budget counts Jo's half of it.
    await page.goto("/app/budget/transactions");
    const row = page.getByRole("listitem").filter({ hasText: PAYEE });
    await expect(row).toContainText("£100.00");
    await expect(row).toContainText("of £200.00");

    // Sam owes Jo the other half, and Settle up clears it (BUD-5).
    await page.goto("/app/budget/balances");
    await expect(page.getByRole("heading", { name: "Sam owes you £100.00" })).toBeVisible();
    await page.getByRole("button", { name: "Settle up" }).click();
    const settle = page.getByRole("dialog", { name: "Settle up" });
    await expect(settle.getByRole("textbox", { name: "Amount" })).toHaveValue("100.00");
    await settle.getByRole("button", { name: "Record" }).click();
    await expect(page.getByRole("heading", { name: "You and Sam are settled" })).toBeVisible();
  } finally {
    await cleanUp(page.request);
    await setBudget(page, false);
  }
});

// MEM-1: `budget.manage` is admins' and adults' only.
test("BUD-1: a child has no Budget, even with it on", async ({ page, browser }) => {
  await setBudget(page, true);
  const members = (await (await page.request.get("/api/v1/members")).json()) as {
    id: string;
    name: string;
  }[];
  const kitId = members.find((member) => member.name === "Kit")?.id ?? "";
  const kit = { email: "kit-budget@example.com", password: "kit-budget-e2e-password" };
  const given = await page.request.put(`/api/v1/members/${kitId}/login`, { data: kit });
  expect(given.status(), await given.text()).toBe(200);
  // A context of its own, signed out: signing Kit in here mustn't end the admin's shared session (#1092). Its state is
  // the config's own, the HTTPS notice acknowledged, or the notice would hide the sign-in form (#1848).
  const { origin } = new URL(E2E_BASE_URL);
  const child = await browser.newContext({
    baseURL: E2E_BASE_URL,
    storageState: {
      cookies: [],
      origins: [
        { origin, localStorage: [{ name: "lantern.insecure-context-acknowledged", value: "1" }] },
      ],
    },
  });
  try {
    const kitPage = await child.newPage();
    await kitPage.goto("/login");
    await signInThroughForm(kitPage, kit);
    await expect(
      kitPage.getByRole("navigation", { name: "Sections" }).getByRole("link", { name: "Budget" }),
    ).toHaveCount(0);
    await kitPage.goto("/app/budget");
    await expect(kitPage.getByText("The budget is for adults and admins.")).toBeVisible();
    expect((await kitPage.request.get("/api/v1/budgets")).status()).toBe(403);
  } finally {
    await child.close();
    await page.request.delete(`/api/v1/members/${kitId}/login`);
    await setBudget(page, false);
  }
});
