// display-lists.spec.ts: the Lists tab on a paired display: an item typed on the display's own keyboard, and a bought
// item put back from the suggestion strip; a display without editLists asking for a PIN before adding.

// Every list control keeping the display on /display; and an offline display working on its lists through a reload,
// each change reaching the server once on reconnect.

import {
  expect,
  test,
  type APIRequestContext,
  type BrowserContext,
  type Page,
} from "@playwright/test";
import { E2E_BASE_URL, expectOnDisplay, pairDisplay } from "./display.ts";
import { E2E_AUTH } from "./household.ts";
import { startLocalOrigin } from "./local-origin.ts";
import { cacheSaved } from "./offline-cache.ts";

interface BoardList {
  id: string;
  name: string;
  isDefaultGrocery: boolean;
  items: { id: string; text: string; checked: boolean }[];
}

/**
 * The board as the server has it.
 *
 * @param request - A request context signed in as the admin.
 * @returns Every list with its items.
 */
async function board(request: APIRequestContext): Promise<BoardList[]> {
  return (await (await request.get("/api/v1/lists")).json()) as BoardList[];
}

/**
 * The household's Grocery list.
 *
 * @param request - A request context signed in as the admin.
 * @returns The list.
 */
async function grocery(request: APIRequestContext): Promise<BoardList> {
  const list = (await board(request)).find((entry) => entry.isDefaultGrocery);
  if (list === undefined) throw new Error("Setup makes a Grocery list.");
  return list;
}

/**
 * Removes Grocery items by text.
 *
 * @param request - A request context signed in as the admin.
 * @param texts - The items' texts.
 */
async function removeItems(request: APIRequestContext, texts: string[]): Promise<void> {
  const list = await grocery(request);
  for (const item of list.items.filter((entry) => texts.includes(entry.text))) {
    await request.delete(`/api/v1/lists/${list.id}/items/${item.id}`);
  }
}

/**
 * Sets a display's no-PIN toggle for lists.
 *
 * @param admin - A context signed in as the admin.
 * @param name - The display's name.
 * @param editLists - Whether it may change lists without a PIN.
 */
async function setEditLists(
  admin: BrowserContext,
  name: string,
  editLists: boolean,
): Promise<void> {
  const devices = (await (await admin.request.get("/api/v1/devices")).json()) as {
    id: string;
    name: string;
  }[];
  const device = devices.find((entry) => entry.name === name);
  const patched = await admin.request.patch(`/api/v1/devices/${device?.id ?? ""}`, {
    data: { settings: { permissions: { editEvents: true, editLists } } },
  });
  expect(patched.status(), await patched.text()).toBe(200);
}

/**
 * Presses keys on the display's keyboard.
 *
 * @param page - The display.
 * @param names - The keys' accessible names, in order.
 */
async function press(page: Page, names: string[]): Promise<void> {
  const keyboard = page.getByRole("group", { name: "Keyboard" });
  for (const name of names) await keyboard.getByRole("button", { name, exact: true }).click();
}

test("LST-4: a display adds a grocery item with the on-screen keyboard, and the suggestion strip unchecks a bought item", async ({
  browser,
}) => {
  const display = await pairDisplay(browser, "Lists keyboard E2E", { width: 1920, height: 1080 });
  const admin = await browser.newContext({ baseURL: E2E_BASE_URL, storageState: E2E_AUTH.admin });
  try {
    // Saffron, bought last time: checked on the Grocery list.
    const list = await grocery(admin.request);
    const added = await admin.request.post(`/api/v1/lists/${list.id}/items`, {
      data: { text: "Saffron" },
    });
    expect(added.status(), await added.text()).toBe(201);
    const { id } = (await added.json()) as { id: string };
    await admin.request.patch(`/api/v1/lists/${list.id}/items/${id}`, { data: { checked: true } });

    const page = await display.newPage();
    await page.goto("/display/lists");
    const column = page.getByRole("region", { name: "Grocery" });
    const field = page.getByLabel("Add an item to Grocery");
    await field.click();
    await press(page, ["T", "h", "y", "m", "e", "Enter"]);
    await expect(column.getByRole("checkbox", { name: "Thyme" })).toBeVisible();
    // Enter keeps the field, empty, for the next item.
    await expect(field).toBeFocused();
    await expect(field).toHaveValue("");

    await press(page, ["S", "a", "f"]);
    await page
      .getByRole("group", { name: "Suggestions" })
      .getByRole("button", { name: "Put Saffron back on the list" })
      .click();
    await expect(column.getByRole("checkbox", { name: "Saffron" })).toHaveAttribute(
      "aria-checked",
      "false",
    );
    await expect(field).toHaveValue("");
    await expect
      .poll(
        async () =>
          (await grocery(admin.request)).items.find((item) => item.text === "Saffron")?.checked,
      )
      .toBe(false);
  } finally {
    await removeItems(admin.request, ["Thyme", "Saffron"]);
    await display.close();
    await admin.close();
  }
});

test("MEM-1: a display with editLists off asks for a PIN before adding", async ({ browser }) => {
  const display = await pairDisplay(browser, "Lists locked E2E", { width: 1920, height: 1080 });
  const admin = await browser.newContext({ baseURL: E2E_BASE_URL, storageState: E2E_AUTH.admin });
  try {
    await setEditLists(admin, "Lists locked E2E", false);
    const page = await display.newPage();
    await page.goto("/display/lists");
    const field = page.getByLabel("Add an item to Grocery");
    await field.click();
    await press(page, ["K", "a", "l", "e", "Enter"]);
    await expect(page.getByRole("dialog", { name: "Who's unlocking?" })).toBeVisible();
    expect((await grocery(admin.request)).items.some((item) => item.text === "Kale")).toBe(false);
  } finally {
    await removeItems(admin.request, ["Kale"]);
    await display.close();
    await admin.close();
  }
});

test("DSP-5: on a display, a chip's second tap opens /display/lists/<id>, New list opens /display/lists/new and Edit opens /display/lists/<id>/edit (with editLists on no PIN, off a PIN first), and the Lists menu has no Products", async ({
  browser,
}) => {
  const display = await pairDisplay(browser, "Lists routes E2E", { width: 1920, height: 1080 });
  const admin = await browser.newContext({ baseURL: E2E_BASE_URL, storageState: E2E_AUTH.admin });
  try {
    const { id } = await grocery(admin.request);
    const page = await display.newPage();
    await page.goto("/display/lists");
    const chip = page
      .getByRole("group", { name: "Lists" })
      .getByRole("button", { name: /Grocery/ });
    await chip.click();
    await expect(chip).toHaveAttribute("aria-pressed", "true");
    await chip.click();
    await expect(page).toHaveURL(new RegExp(`/display/lists/${id}$`));
    await expectOnDisplay(page);
    await page.getByRole("button", { name: "All lists" }).click();
    await expect(page).toHaveURL(/\/display\/lists$/);

    // editLists is on: the editors open without a PIN, at the display's own addresses.
    await page.getByRole("button", { name: "New list" }).click();
    await expect(page).toHaveURL(/\/display\/lists\/new$/);
    await expect(page.getByRole("dialog", { name: "New list" })).toBeVisible();
    await expectOnDisplay(page);
    await page.keyboard.press("Escape");
    await expect(page).toHaveURL(/\/display\/lists$/);
    await page.getByRole("button", { name: "Grocery: list actions" }).click();
    // Nothing that leaves the display: no sharing here, and the Products page is the app's.
    await expect(page.getByRole("menuitem", { name: "Share…" })).toHaveCount(0);
    await page.getByRole("menuitem", { name: "Edit list" }).click();
    await expect(page).toHaveURL(new RegExp(`/display/lists/${id}/edit$`));
    await expect(page.getByRole("dialog", { name: "Edit Grocery" })).toBeVisible();
    await expectOnDisplay(page);
    await page.keyboard.press("Escape");
    await expect(page.getByRole("button", { name: "Products" })).toHaveCount(0);

    // editLists off: New list asks for a PIN first, and the editor's address alone shows the board.
    await setEditLists(admin, "Lists routes E2E", false);
    // The open display hears of it on its stream. The reload starts from the saved cache (DSP-8), so wait until that
    // has it too: from the old setting, New list opens the editor before the refetch lands (#326).
    await expect.poll(() => cacheSaved(page, '"editLists":false')).toBe(true);
    await page.goto("/display/lists");
    await page.getByRole("button", { name: "New list" }).click();
    await expect(page.getByRole("dialog", { name: "Who's unlocking?" })).toBeVisible();
    await expect(page).toHaveURL(/\/display\/lists$/);
    await page.keyboard.press("Escape");
    await page.goto("/display/lists/new");
    await expect(page).toHaveURL(/\/display\/lists$/);
    await expect(page.getByRole("dialog", { name: "New list" })).toHaveCount(0);
    await expectOnDisplay(page);
  } finally {
    await display.close();
    await admin.close();
  }
});

test("DSP-8: an offline display shows every list, checks and adds items, reloads, and on reconnect the server has each change once", async ({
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
  const created = await admin.request.post("/api/v1/lists", {
    data: { name: "Camp E2E", color: "teal", icon: "🏕️", type: "generic" },
  });
  expect(created.status(), await created.text()).toBe(201);
  const camp = (await created.json()) as { id: string };
  await admin.request.post(`/api/v1/lists/${camp.id}/items`, { data: { text: "Tent" } });
  const items = async () =>
    (await board(admin.request)).find((list) => list.id === camp.id)?.items ?? [];
  const paired = await pairDisplay(browser, "Lists offline E2E", { width: 1920, height: 1080 });
  const context = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
  try {
    await context.addCookies(
      (await paired.cookies()).map((cookie) => ({ ...cookie, domain: "localhost", secure: false })),
    );
    const page = await context.newPage();
    await page.goto(`${origin.url}/display/lists`);
    const column = page.getByRole("region", { name: "Camp E2E" });
    await expect(column.getByRole("checkbox", { name: "Tent" })).toBeVisible();
    await page.evaluate("navigator.serviceWorker.ready.then(() => true)");
    await expect.poll(() => cacheSaved(page, "Tent")).toBe(true);

    origin.setReachable(false);
    const offline = page.getByRole("status").filter({ hasText: /^Offline/ });
    await expect(offline).toBeVisible({ timeout: 15_000 });
    // Every list is there with no signal, Grocery too.
    await expect(page.getByRole("region", { name: "Grocery" })).toBeVisible();
    const field = page.getByLabel("Add an item to Camp E2E");
    await field.fill("Lantern");
    await field.press("Enter");
    await column.getByRole("checkbox", { name: "Tent" }).click();
    await expect(column.locator("[data-pending]").filter({ hasText: "Lantern" })).toBeVisible();

    await expect.poll(() => cacheSaved(page, "Lantern")).toBe(true);
    await page.reload();
    await expect(column.getByRole("checkbox", { name: "Lantern" })).toBeVisible({
      timeout: 30_000,
    });
    await expect(column.locator("[data-pending]").filter({ hasText: "Lantern" })).toBeVisible();
    await expect(offline).toBeVisible({ timeout: 15_000 });
    expect((await items()).map((item) => item.text)).toEqual(["Tent"]);

    origin.setReachable(true);
    await expect(offline).toHaveCount(0, { timeout: 90_000 });
    await expect
      .poll(
        async () => (await items()).map((item) => `${item.text}:${String(item.checked)}`).sort(),
        {
          timeout: 5000,
        },
      )
      .toEqual(["Lantern:false", "Tent:true"]);
  } finally {
    await admin.request.delete(`/api/v1/lists/${camp.id}`);
    await context.close();
    await paired.close();
    await admin.close();
    await origin.stop();
  }
});
