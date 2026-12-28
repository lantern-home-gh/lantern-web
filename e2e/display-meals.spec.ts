// display-meals.spec.ts: the Meals tab on a paired display. Each test pairs its own display and removes what it adds.

// - a meal planned in the app shows within 2 seconds, and the display pages through weeks;
// - paging, Week | Recipes, and the Plan menu keep the display under /display, and the menu has no app pages;
// - Add meal, a meal's card, and Repeat last week each ask for a PIN, since a display can't plan without one;
// - the recipe box and a recipe stay under /display, with their source and Add a recipe as QR codes, no Edit, no
//   image from elsewhere, and Favourite and Delete behind a PIN;
// - with editLists on, Add week to groceries needs no PIN and Open list stays on the display.

import { expect, test, type APIRequestContext, type BrowserContext } from "@playwright/test";
import { E2E_BASE_URL, expectOnDisplay, pairDisplay } from "./display.ts";
import { E2E_AUTH, householdDay } from "./household.ts";

/**
 * Plans a free-text meal through the API.
 *
 * @param request - A request context signed in as the admin.
 * @param kind - The slot's kind.
 * @param freeText - The meal.
 * @returns Its id.
 */
async function plan(request: APIRequestContext, kind: string, freeText: string): Promise<string> {
  const slots = (await (await request.get("/api/v1/meal-slots")).json()) as {
    id: string;
    kind: string;
  }[];
  const created = await request.post("/api/v1/meal-entries", {
    data: { date: householdDay(), slotId: slots.find((slot) => slot.kind === kind)?.id, freeText },
  });
  expect(created.status(), await created.text()).toBe(201);
  return ((await created.json()) as { id: string }).id;
}

/**
 * Adds a recipe through the API.
 *
 * @param request - A request context signed in as the admin.
 * @param title - Its title.
 * @param sourceUrl - Its link.
 * @returns Its id.
 */
async function makeRecipe(
  request: APIRequestContext,
  title: string,
  sourceUrl: string,
): Promise<string> {
  const created = await request.post("/api/v1/recipes", {
    data: { title, sourceUrl, ingredientLines: ["6 tomatoes"] },
  });
  expect(created.status(), await created.text()).toBe(201);
  return ((await created.json()) as { id: string }).id;
}

test("MEAL-1: a meal planned in the app shows on a paired display within 2 seconds, and the display pages through weeks", async ({
  browser,
}) => {
  const display = await pairDisplay(browser, "Meals E2E", { width: 1920, height: 1080 });
  const admin = await browser.newContext({ baseURL: E2E_BASE_URL, storageState: E2E_AUTH.admin });
  let id = "";
  try {
    const page = await display.newPage();
    await page.goto("/display/meals");
    const week = page.getByRole("table", { name: /^Meals,/ });
    await expect(week).toBeVisible();
    id = await plan(admin.request, "dinner", "Display dinner E2E");
    // SPEC Section 4.4: a change reaches every screen within 2 seconds, through the change stream.
    await expect(week.getByText("Display dinner E2E")).toBeVisible({ timeout: 2_000 });

    await page.getByRole("button", { name: "Next week" }).click();
    await expect(page).toHaveURL(/\/display\/meals\?date=\d{4}-\d{2}-\d{2}$/);
    await expectOnDisplay(page);
    await expect(week.getByText("Display dinner E2E")).toHaveCount(0);
    await page.getByRole("button", { name: "This week" }).click();
    await expectOnDisplay(page);
    await expect(week.getByText("Display dinner E2E")).toBeVisible();
  } finally {
    if (id !== "") await admin.request.delete(`/api/v1/meal-entries/${id}`);
    await display.close();
    await admin.close();
  }
});

test("DSP-5: on a display, Week | Recipes and the Plan menu stay under /display; the menu has no Manage templates or Meal slots, and Repeat last week asks for a PIN", async ({
  browser,
}) => {
  const display = await pairDisplay(browser, "Meals menu E2E", { width: 1920, height: 1080 });
  try {
    const page = await display.newPage();
    await page.goto("/display/meals");
    const views = page.getByRole("group", { name: "Meals view" });
    await views.getByRole("button", { name: "Recipes" }).click();
    await expect(page).toHaveURL(/\/display\/meals\/recipes$/);
    await expectOnDisplay(page);
    await views.getByRole("button", { name: "Week" }).click();
    await expect(page).toHaveURL(/\/display\/meals$/);
    await expectOnDisplay(page);

    await page.getByRole("button", { name: "Plan", exact: true }).click();
    await expect(page.getByRole("menuitem", { name: "Manage templates" })).toHaveCount(0);
    await expect(page.getByRole("menuitem", { name: "Meal slots" })).toHaveCount(0);
    await page.getByRole("menuitem", { name: "Repeat last week" }).click();
    await expect(page.getByRole("dialog", { name: "Who's unlocking?" })).toBeVisible();
    await expectOnDisplay(page);
  } finally {
    await display.close();
  }
});

test("MEM-1: on a display, Add meal and tapping a meal's card each ask for a PIN, and the URL stays under /display", async ({
  browser,
}) => {
  const display = await pairDisplay(browser, "Meals PIN E2E", { width: 1920, height: 1080 });
  const admin = await browser.newContext({ baseURL: E2E_BASE_URL, storageState: E2E_AUTH.admin });
  let id = "";
  try {
    id = await plan(admin.request, "lunch", "Locked lunch E2E");
    const page = await display.newPage();
    await page.goto("/display/meals");
    const unlock = page.getByRole("dialog", { name: "Who's unlocking?" });

    await page.getByRole("button", { name: "Add meal" }).click();
    await expect(unlock).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(unlock).toBeHidden();
    await expectOnDisplay(page);

    // The card by its exact name: the header's meals chip names today's lunch too ("Lunch: Locked lunch E2E, …").
    await page.getByRole("button", { name: "Locked lunch E2E", exact: true }).click();
    await expect(unlock).toBeVisible();
    await expectOnDisplay(page);
  } finally {
    if (id !== "") await admin.request.delete(`/api/v1/meal-entries/${id}`);
    await display.close();
    await admin.close();
  }
});

test("DSP-5: a recipe on a display shows its source as a QR code and no link, and has no Edit", async ({
  browser,
}) => {
  const display = await pairDisplay(browser, "Recipe QR E2E", { width: 1920, height: 1080 });
  const admin = await browser.newContext({ baseURL: E2E_BASE_URL, storageState: E2E_AUTH.admin });
  let id = "";
  try {
    id = await makeRecipe(admin.request, "QR soup E2E", "https://recipes.example.com/qr-soup");
    const page = await display.newPage();
    await page.goto(`/display/meals/recipes/${id}`);
    await expect(page.getByRole("heading", { name: "QR soup E2E" })).toBeVisible();
    await expect(
      page.getByRole("img", { name: "Scan to open recipes.example.com on a phone" }),
    ).toBeVisible();
    await expect(page.getByRole("link", { name: /recipes\.example\.com/ })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Edit", exact: true })).toHaveCount(0);
  } finally {
    if (id !== "") await admin.request.delete(`/api/v1/recipes/${id}`);
    await display.close();
    await admin.close();
  }
});

// Recipe pictures are Lantern's own copies (#240), on a display as in the app.
test("MEAL-3: a display loads no image from outside Lantern", async ({ browser }) => {
  const display = await pairDisplay(browser, "Recipe images E2E", { width: 1920, height: 1080 });
  const admin = await browser.newContext({ baseURL: E2E_BASE_URL, storageState: E2E_AUTH.admin });
  let id = "";
  try {
    id = await makeRecipe(
      admin.request,
      "Image soup E2E",
      "https://recipes.example.com/image-soup",
    );
    const page = await display.newPage();
    const images: string[] = [];
    page.on("request", (request) => {
      if (request.resourceType() === "image") images.push(request.url());
    });
    await page.goto("/display/meals/recipes");
    await expect(page.getByRole("link", { name: "Image soup E2E" })).toBeVisible();
    await page.goto(`/display/meals/recipes/${id}`);
    await expect(page.getByRole("heading", { name: "Image soup E2E" })).toBeVisible();
    const { origin } = new URL(E2E_BASE_URL);
    for (const url of images) expect(new URL(url).origin, url).toBe(origin);
  } finally {
    if (id !== "") await admin.request.delete(`/api/v1/recipes/${id}`);
    await display.close();
    await admin.close();
  }
});

test("DSP-5: on a display, Recipes, a recipe card, and All recipes stay under /display, and the box offers Add a recipe as a QR code", async ({
  browser,
}) => {
  const display = await pairDisplay(browser, "Recipe paths E2E", { width: 1920, height: 1080 });
  const admin = await browser.newContext({ baseURL: E2E_BASE_URL, storageState: E2E_AUTH.admin });
  let id = "";
  try {
    id = await makeRecipe(admin.request, "Card soup E2E", "https://recipes.example.com/card-soup");
    const page = await display.newPage();
    await page.goto("/display/meals");
    await page
      .getByRole("group", { name: "Meals view" })
      .getByRole("button", { name: "Recipes" })
      .click();
    await expect(page).toHaveURL(/\/display\/meals\/recipes$/);
    await expectOnDisplay(page);
    await expect(page.getByRole("img", { name: "Scan to add a recipe on a phone" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Add recipe" })).toHaveCount(0);

    await page.getByRole("link", { name: "Card soup E2E" }).click();
    await expect(page).toHaveURL(new RegExp(`/display/meals/recipes/${id}$`));
    await expectOnDisplay(page);
    await page.getByRole("button", { name: "All recipes" }).click();
    await expect(page).toHaveURL(/\/display\/meals\/recipes$/);
    await expectOnDisplay(page);
  } finally {
    if (id !== "") await admin.request.delete(`/api/v1/recipes/${id}`);
    await display.close();
    await admin.close();
  }
});

test("MEM-1: on a display, Favourite and Delete each ask for a PIN, and the URL stays under /display", async ({
  browser,
}) => {
  const display = await pairDisplay(browser, "Recipe PIN E2E", { width: 1920, height: 1080 });
  const admin = await browser.newContext({ baseURL: E2E_BASE_URL, storageState: E2E_AUTH.admin });
  let id = "";
  try {
    id = await makeRecipe(
      admin.request,
      "Locked soup E2E",
      "https://recipes.example.com/locked-soup",
    );
    const page = await display.newPage();
    await page.goto(`/display/meals/recipes/${id}`);
    const unlock = page.getByRole("dialog", { name: "Who's unlocking?" });
    for (const name of ["Favourite", "Delete"]) {
      await page.getByRole("button", { name, exact: true }).click();
      await expect(unlock, name).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(unlock).toBeHidden();
      await expectOnDisplay(page);
    }
  } finally {
    if (id !== "") await admin.request.delete(`/api/v1/recipes/${id}`);
    await display.close();
    await admin.close();
  }
});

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

test("MEAL-4: on a display with editLists on, Add week to groceries needs no PIN, and Open list lands on /display/lists/<id>", async ({
  browser,
}) => {
  const display = await pairDisplay(browser, "Meals groceries E2E", { width: 1920, height: 1080 });
  const admin = await browser.newContext({ baseURL: E2E_BASE_URL, storageState: E2E_AUTH.admin });
  let recipeId = "";
  let entryId = "";
  try {
    await setEditLists(admin, "Meals groceries E2E", true);
    const created = await admin.request.post("/api/v1/recipes", {
      data: { title: "Display soup E2E", ingredientLines: ["4 leeks"] },
    });
    recipeId = ((await created.json()) as { id: string }).id;
    const slots = (await (await admin.request.get("/api/v1/meal-slots")).json()) as {
      id: string;
      kind: string;
    }[];
    const planned = await admin.request.post("/api/v1/meal-entries", {
      data: {
        date: householdDay(),
        slotId: slots.find((slot) => slot.kind === "dinner")?.id,
        recipeId,
      },
    });
    entryId = ((await planned.json()) as { id: string }).id;

    const page = await display.newPage();
    await page.goto("/display/meals");
    await page.getByRole("button", { name: "Add week to groceries" }).click();
    const dialog = page.getByRole("dialog", { name: "Add this week to groceries" });
    await expect(dialog).toBeVisible();
    await expect(page.getByRole("dialog", { name: "Who's unlocking?" })).toHaveCount(0);
    await dialog.getByRole("button", { name: "Add to list" }).click();
    await page.getByRole("button", { name: "Open list" }).click();
    await expect(page).toHaveURL(/\/display\/lists\/[0-9a-f-]{36}$/);
    await expectOnDisplay(page);
  } finally {
    const board = (await (await admin.request.get("/api/v1/lists")).json()) as {
      id: string;
      items: { id: string; text: string }[];
    }[];
    for (const list of board) {
      for (const item of list.items.filter((entry) => entry.text === "leeks")) {
        await admin.request.delete(`/api/v1/lists/${list.id}/items/${item.id}`);
      }
    }
    if (entryId !== "") await admin.request.delete(`/api/v1/meal-entries/${entryId}`);
    if (recipeId !== "") await admin.request.delete(`/api/v1/recipes/${recipeId}`);
    await display.close();
    await admin.close();
  }
});
