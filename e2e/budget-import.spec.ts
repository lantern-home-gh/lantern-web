// budget-import.spec.ts: importing a bank statement on the runtime image: a UK-shaped CSV read in the browser, its
// money out filed under Groceries and imported, the same file found imported before, and the import undone.

// The budget is switched off again at the end, so the specs after this one see the sidebar they expect. Importing the
// three banks' fixture files end to end is in packages/core/src/budget/imports.int.test.ts.

import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { E2E_AUTH, householdDay } from "./household.ts";

test.use({ storageState: E2E_AUTH.admin, viewport: { width: 1440, height: 900 } });

/** The account this test imports into, whose imports it undoes before and after. */
const ACCOUNT = "E2E bank";

/** A UTF-8 byte order mark, which UK banks' exports start with. */
const BOM = String.fromCodePoint(0xfeff);

/**
 * A statement shaped like a UK bank's, this month: two payments out and a salary in.
 *
 * @returns The file's bytes, a byte order mark first as such banks write them.
 */
function statement(): Buffer {
  const [year, month] = householdDay().split("-");
  const day = (date: string) => `${date}/${month ?? ""}/${year ?? ""}`;
  const lines = [
    "Date,Type,Description,Paid out,Paid in,Balance",
    `${day("03")},DEB,CORNER GROCER E2E,23.45,,976.55`,
    `${day("02")},DEB,MARKET HALL E2E,4.20,,1000.00`,
    `${day("01")},BGC,MUSTER LTD E2E,,"1,004.20",1004.20`,
  ];
  return Buffer.from(`${BOM}${lines.join("\r\n")}\r\n`, "utf-8");
}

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
 * Undoes what an earlier attempt of this test imported into its account, so its lines import afresh.
 *
 * @param request - The admin's request context.
 */
async function cleanUp(request: APIRequestContext): Promise<void> {
  const response = await request.get("/api/v1/budget/imports");
  if (!response.ok()) return;
  const { accounts, imports } = (await response.json()) as {
    accounts: { id: string; name: string }[];
    imports: { id: string; accountId: string; undoneAt: string | null }[];
  };
  const ours = new Set(
    accounts.filter((account) => account.name === ACCOUNT).map((account) => account.id),
  );
  for (const entry of imports.filter(
    (candidate) => ours.has(candidate.accountId) && candidate.undoneAt === null,
  )) {
    await request.delete(`/api/v1/budget/imports/${entry.id}`);
  }
}

/**
 * Chooses the test's account, making it the first time.
 *
 * @param page - The admin's page, on Import.
 */
async function chooseAccount(page: Page): Promise<void> {
  const account = page.getByLabel("Account", { exact: true });
  if ((await account.getByRole("option", { name: ACCOUNT }).count()) > 0) {
    await account.selectOption({ label: ACCOUNT });
  } else {
    await account.selectOption({ label: "New account" });
    await page.getByLabel("Account name").fill(ACCOUNT);
  }
}

test("BUD-7: import a statement, find it imported before, and undo it", async ({ page }) => {
  await setBudget(page, true);
  try {
    await cleanUp(page.request);
    await page.goto("/app/budget/transactions");
    await page.getByRole("button", { name: "Import a statement" }).click();
    await expect(page.getByRole("heading", { name: "Import a statement", level: 1 })).toBeVisible();
    await chooseAccount(page);
    const file = { name: "e2e-statement.csv", mimeType: "text/csv", buffer: statement() };
    await page.getByLabel("Statement file (CSV)").setInputFiles(file);
    // The columns are guessed from the header's words: dates day first, money out and money in.
    await expect(page.getByText("3 transactions read.")).toBeVisible();

    // The two payments start ticked and the salary doesn't; one select files both.
    await page
      .getByLabel("File the 2 ticked lines without a category under")
      .selectOption({ label: "Groceries" });
    await page.getByRole("button", { name: "Import 2 transactions" }).click();
    await expect(page.getByText("2 transactions imported.")).toBeVisible();

    // The same file again: both payments were imported before, so nothing starts ticked and Import waits.
    await chooseAccount(page);
    await page.getByLabel("Statement file (CSV)").setInputFiles(file);
    await expect(page.getByText("Imported before")).toHaveCount(2);
    await expect(page.getByRole("button", { name: "Import", exact: true })).toHaveAttribute(
      "aria-disabled",
      "true",
    );

    // Undone from Past imports, after a confirmation.
    await page.getByRole("button", { name: "Undo import" }).first().click();
    const dialog = page.getByRole("alertdialog", { name: "Undo this import?" });
    await dialog.getByRole("button", { name: "Undo import" }).click();
    await expect(page.getByText("Import undone.")).toBeVisible();
    await expect(page.getByText("Undone", { exact: true }).first()).toBeVisible();
  } finally {
    await cleanUp(page.request);
    await setBudget(page, false);
  }
});
