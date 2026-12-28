// list-sync.spec.ts: lists kept in step between devices (LST) on the runtime image.

// An item added on a phone shows on a display within SYNC_TIMEOUT at three display sizes, two devices adding at the
// same moment both keep their items, and a check made on a display reaches the phone within SYNC_TIMEOUT.

import {
  expect,
  test,
  type APIRequestContext,
  type Browser,
  type BrowserContext,
} from "@playwright/test";
import { E2E_BASE_URL, pairDisplay } from "./display.ts";
import { E2E_AUTH } from "./household.ts";

/** How soon a change made on one device must show on another (SPEC Section 13's two seconds). */
const SYNC_TIMEOUT = 2000;

/**
 * The household's Grocery list's id and items.
 *
 * @param request - A request context signed in as the admin.
 * @returns The list.
 */
async function grocery(
  request: APIRequestContext,
): Promise<{ id: string; items: { id: string; text: string; checked: boolean }[] }> {
  const lists = (await (await request.get("/api/v1/lists")).json()) as {
    id: string;
    isDefaultGrocery: boolean;
    items: { id: string; text: string; checked: boolean }[];
  }[];
  const list = lists.find((entry) => entry.isDefaultGrocery);
  if (list === undefined) throw new Error("Setup makes a Grocery list.");
  return list;
}

/**
 * A phone signed in as the admin.
 *
 * @param browser - The browser.
 * @returns Its context.
 */
async function phone(browser: Browser): Promise<BrowserContext> {
  return browser.newContext({
    baseURL: E2E_BASE_URL,
    storageState: E2E_AUTH.admin,
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });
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

for (const size of [
  { width: 1280, height: 800 },
  { width: 1920, height: 1080 },
  { width: 1080, height: 1920 },
] as const) {
  const label = `${String(size.width)}×${String(size.height)}`;
  test(`LST: an item added on a phone shows on a display within 2 seconds at ${label}`, async ({
    browser,
  }) => {
    const text = `Sync E2E ${String(size.width)}`;
    const display = await pairDisplay(browser, `List sync ${label}`, size);
    const hand = await phone(browser);
    try {
      const wall = await display.newPage();
      await wall.goto("/display/lists");
      const shown = wall.getByRole("region", { name: "Grocery" });
      await expect(shown).toBeVisible();
      const page = await hand.newPage();
      await page.goto("/app/lists");
      const field = page.getByLabel("Add an item to Grocery");
      await field.fill(text);
      await field.press("Enter");
      await expect(shown.getByRole("checkbox", { name: text })).toBeVisible({
        timeout: SYNC_TIMEOUT,
      });
    } finally {
      await removeItems(hand.request, [text]);
      await display.close();
      await hand.close();
    }
  });
}

test("LST-5: two devices adding at once both keep their items", async ({ browser }) => {
  const display = await pairDisplay(browser, "List sync both", { width: 1920, height: 1080 });
  const hand = await phone(browser);
  const texts = ["Both E2E phone", "Both E2E display"];
  try {
    const wall = await display.newPage();
    await wall.goto("/display/lists");
    const page = await hand.newPage();
    await page.goto("/app/lists");
    const fields = [
      page.getByLabel("Add an item to Grocery"),
      wall.getByLabel("Add an item to Grocery"),
    ];
    await Promise.all(fields.map((field, index) => field.fill(texts[index] ?? "")));
    await Promise.all(fields.map((field) => field.press("Enter")));
    for (const surface of [page, wall]) {
      for (const text of texts) {
        await expect(
          surface.getByRole("region", { name: "Grocery" }).getByRole("checkbox", { name: text }),
        ).toBeVisible({ timeout: SYNC_TIMEOUT });
      }
    }
    await expect
      .poll(async () =>
        (await grocery(hand.request)).items
          .filter((item) => texts.includes(item.text))
          .map((item) => item.text)
          .sort(),
      )
      .toEqual([...texts].sort());
  } finally {
    await removeItems(hand.request, texts);
    await display.close();
    await hand.close();
  }
});

test("LST: a check on the display reaches the phone within 2 seconds", async ({ browser }) => {
  const display = await pairDisplay(browser, "List sync check", { width: 1920, height: 1080 });
  const hand = await phone(browser);
  const text = "Check E2E";
  try {
    const list = await grocery(hand.request);
    const added = await hand.request.post(`/api/v1/lists/${list.id}/items`, { data: { text } });
    expect(added.status(), await added.text()).toBe(201);
    const wall = await display.newPage();
    await wall.goto("/display/lists");
    const page = await hand.newPage();
    await page.goto("/app/lists");
    const onPhone = page
      .getByRole("region", { name: "Grocery" })
      .getByRole("checkbox", { name: text });
    await expect(onPhone).toHaveAttribute("aria-checked", "false");
    await wall
      .getByRole("region", { name: "Grocery" })
      .getByRole("checkbox", { name: text })
      .click();
    // Checked, it folds into the phone's checked section, which starts closed.
    await expect(onPhone).toHaveCount(0, { timeout: SYNC_TIMEOUT });
  } finally {
    await removeItems(hand.request, [text]);
    await display.close();
    await hand.close();
  }
});
