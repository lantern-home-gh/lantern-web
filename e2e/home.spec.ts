// home.spec.ts: Home in the app on the runtime image: signed in, /app opens on it, each card opens its screen, and an
// address from when the calendar was /app goes on to the calendar.

import { expect, test, type Locator } from "@playwright/test";
import { E2E_BASE_URL, pairDisplay } from "./display.ts";
import { E2E_ADMIN, E2E_AUTH, householdDay } from "./household.ts";
import { libraryPhoto, serveLibrary, srcOf } from "./library.ts";

test.use({ storageState: E2E_AUTH.admin, viewport: { width: 1440, height: 900 } });

test("DASH-1: signed in, /app opens on Home, which greets the member and opens each card's screen", async ({
  page,
}) => {
  await page.goto("/app");
  const home = page.getByRole("region", { name: "Home" });
  await expect(home.getByRole("heading", { level: 1 })).toHaveText(
    new RegExp(`^Good (morning|afternoon|evening), ${E2E_ADMIN.name}$`),
  );
  for (const [card, url] of [
    ["Today", /\/app\/calendar$/],
    ["Meals", /\/app\/meals$/],
    // The Grocery card opens the Grocery list itself (#499).
    ["Grocery", /\/app\/lists\/[0-9a-f-]+$/],
    ["To-dos", /\/app\/todos$/],
    ["Countdowns", /\/app\/countdowns$/],
    ["Chores", /\/app\/chores$/],
    ["Photos", /\/app\/photos$/],
  ] as const) {
    await home.getByRole("region", { name: card }).getByRole("link", { name: card }).click();
    await expect(page).toHaveURL(url);
    await page.goBack();
    await expect(home).toBeVisible();
  }
});

test("DASH-1: an address from when the calendar was /app goes on to the calendar, with its view", async ({
  page,
}) => {
  await page.goto("/app?date=2031-03-12&view=week");
  await expect(page).toHaveURL(/\/app\/calendar\?date=2031-03-12&view=week$/);
  await expect(page.getByRole("region", { name: "Calendar" })).toBeVisible();
});

test("DASH-1: the agenda card shows today's events and the week ahead, and an event opens its detail", async ({
  page,
}) => {
  const made: string[] = [];
  const add = async (title: string, startDate: string, endDate: string) => {
    const response = await page.request.post("/api/v1/events", {
      data: { title, when: { allDay: true, startDate, endDate }, memberIds: [] },
    });
    expect(response.status(), await response.text()).toBe(201);
    made.push(((await response.json()) as { id: string }).id);
  };
  try {
    await add("Bin day E2E", householdDay(0), householdDay(1));
    await add("Bake sale E2E", householdDay(1), householdDay(2));
    await page.goto("/app");
    const agenda = page
      .getByRole("region", { name: "Home" })
      .getByRole("region", { name: "Today" });
    await expect(agenda.getByRole("listitem").filter({ hasText: "Bake sale E2E" })).toBeVisible();
    // Today's event opens its detail, read only: Home offers no edits.
    await agenda.getByRole("button", { name: /Bin day E2E/ }).click();
    const detail = page.getByRole("dialog", { name: "Bin day E2E" });
    await expect(detail).toBeVisible();
    await expect(detail.getByRole("button", { name: "Edit" })).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(detail).toBeHidden();
  } finally {
    for (const id of made) await page.request.delete(`/api/v1/events/${id}`);
  }
});

test("DASH-1: the meals card says nothing is planned, then leads with tonight's dinner", async ({
  page,
}) => {
  const slots = (await (await page.request.get("/api/v1/meal-slots")).json()) as {
    id: string;
    kind: string;
  }[];
  const dinner = slots.find((slot) => slot.kind === "dinner");
  if (dinner === undefined) throw new Error("The household has a dinner slot.");
  await page.goto("/app");
  const meals = page.getByRole("region", { name: "Home" }).getByRole("region", { name: "Meals" });
  await expect(meals).toContainText("No meals planned today");

  const created = await page.request.post("/api/v1/meal-entries", {
    data: { date: householdDay(0), slotId: dinner.id, freeText: "Fish pie E2E" },
  });
  expect(created.status(), await created.text()).toBe(201);
  const { id } = (await created.json()) as { id: string };
  try {
    // The change notice brings it in, under Tonight.
    await expect(meals).toContainText("Tonight");
    await expect(meals).toContainText("Fish pie E2E");
  } finally {
    await page.request.delete(`/api/v1/meal-entries/${id}`);
  }
});

test("DASH-1: the to-dos card lists the overdue and today's to-dos and checks one off, and the countdowns card names the next", async ({
  page,
}) => {
  const created = await page.request.post("/api/v1/lists", {
    data: { name: "Home jobs E2E", color: "teal", icon: "✅", type: "todo" },
  });
  expect(created.status(), await created.text()).toBe(201);
  const list = (await created.json()) as { id: string };
  const countdown = await page.request.post("/api/v1/countdowns", {
    data: { title: "Beach E2E", emoji: "🏖️", target: { kind: "date", date: householdDay(5) } },
  });
  expect(countdown.status(), await countdown.text()).toBe(201);
  const { id: countdownId } = (await countdown.json()) as { id: string };
  try {
    for (const [text, offset] of [
      ["Vet E2E", -1],
      ["Library E2E", 0],
      ["Lawn E2E", 1],
    ] as const) {
      const added = await page.request.post(`/api/v1/lists/${list.id}/items`, {
        data: { text, dueDate: householdDay(offset) },
      });
      expect(added.status(), await added.text()).toBe(201);
    }
    await page.goto("/app");
    const home = page.getByRole("region", { name: "Home" });
    const todos = home.getByRole("region", { name: "To-dos" });
    await expect(todos.getByRole("checkbox", { name: /Vet E2E/ })).toBeVisible();
    await expect(todos).toContainText("Overdue");
    // Tomorrow's waits for tomorrow.
    await expect(todos.getByRole("checkbox", { name: /Lawn E2E/ })).toHaveCount(0);
    await todos.getByRole("checkbox", { name: /Library E2E/ }).click();
    await expect(todos.getByRole("checkbox", { name: /Library E2E/ })).toHaveCount(0);
    await expect
      .poll(async () => {
        const lists = (await (await page.request.get("/api/v1/lists")).json()) as {
          id: string;
          items: { text: string; checked: boolean }[];
        }[];
        return lists
          .find((entry) => entry.id === list.id)
          ?.items.find((item) => item.text === "Library E2E")?.checked;
      })
      .toBe(true);

    await expect(home.getByRole("region", { name: "Countdowns" })).toContainText("Beach E2E");
  } finally {
    await page.request.delete(`/api/v1/lists/${list.id}`);
    await page.request.delete(`/api/v1/countdowns/${countdownId}`);
  }
});

// The test stack has no worker and no Immich, so these answer the library in the browser (`e2e/library.ts`), with the
// service worker blocked so the made-up renditions reach the page.
test.describe("the photos card", () => {
  test.use({ serviceWorkers: "block" });

  test("DASH-1: with no photos, the photos card says so and offers nothing to add", async ({
    page,
  }) => {
    await serveLibrary(page, { recent: [], library: [] });
    await page.goto("/app");
    const card = page.getByRole("region", { name: "Home" }).getByRole("region", { name: "Photos" });
    await expect(card).toContainText("No photos yet");
    // Photos come only from Immich: nothing but the title to press.
    await expect(card.getByRole("button")).toHaveCount(0);
    await expect(card.getByRole("link")).toHaveCount(1);
  });

  test("DASH-1: the photos card shows one of Recently added's photos with its caption, and opens Photos", async ({
    page,
  }) => {
    const recent = [libraryPhoto(1, "Pumpkin patch E2E"), libraryPhoto(2, "Beach E2E")];
    const asked = await serveLibrary(page, {
      recent,
      library: [libraryPhoto(3, "Library E2E")],
    });
    await page.goto("/app");
    const card = page.getByRole("region", { name: "Home" }).getByRole("region", { name: "Photos" });
    // Recently added plays shuffled, a new order each visit (#760), with the next photo loading unseen beside the one
    // on screen (#888): whichever is on screen is one of Recently added's, never the library's, with its own caption.
    const current = card.locator('[data-slide="current"]');
    await expect(current).toHaveAttribute("data-loaded", "true");
    const id = await current.getAttribute("data-photo");
    const shown = recent.find((photo) => photo.id === id);
    expect(shown, `the photo on screen, ${id ?? "none"}, is Recently added's`).toBeDefined();
    // A photo shown whole sits on a blurred copy of itself, so the photo is the slide's last image.
    const image = current.locator("img").last();
    await expect(image).toHaveAttribute("src", srcOf(shown?.displayUrl ?? ""));
    // The card is last. Loaded, the picture has a width of its own.
    await image.scrollIntoViewIfNeeded();
    await expect(image).not.toHaveJSProperty("naturalWidth", 0);
    await expect(card).toContainText(shown?.caption ?? "");
    // The server orders and cuts Recently added's page by when photos were added, as asked.
    expect(asked.find((query) => query.get("album") === "recent")?.get("order")).toBe("added");
    await card.getByRole("link", { name: "Photos" }).click();
    await expect(page).toHaveURL(/\/app\/photos$/);
  });
});

// DASH-2's acceptance: an arrangement kept on the server follows the member to another browser.
/**
 * The first two cards of Home's top row, left to right. Cards are dealt into columns (#695), so the page's order goes
 * column by column; the top row is where the arrangement's first cards show, one per column, and regions inside a card
 * (a member's chores) sit below its top.
 *
 * @param home - The Home region.
 * @returns The cards' names.
 */
async function topRow(home: Locator): Promise<string[]> {
  const cards = await Promise.all(
    (await home.getByRole("region").all()).map(async (region) => ({
      name: (await region.getAttribute("aria-label")) ?? "",
      box: await region.boundingBox(),
    })),
  );
  const shown = cards.flatMap((card) => (card.box === null ? [] : [{ ...card, box: card.box }]));
  const top = Math.min(...shown.map((card) => card.box.y));
  return shown
    .filter((card) => Math.abs(card.box.y - top) < 2)
    .sort((a, b) => a.box.x - b.box.x)
    .slice(0, 2)
    .map((card) => card.name);
}

test("DASH-2: an arrangement made in one browser shows in another, until the member goes back to the household's", async ({
  page,
  browser,
}) => {
  const other = await browser.newContext({
    baseURL: E2E_BASE_URL,
    storageState: E2E_AUTH.admin,
    viewport: { width: 1440, height: 900 },
  });
  try {
    await page.goto("/app");
    const home = page.getByRole("region", { name: "Home" });
    await expect(home.getByRole("region", { name: "Countdowns" })).toBeVisible();
    // On a wide screen Customise edits Home in place (#1800): To-dos is moved from the keyboard, four columns right
    // into the space the hidden countdowns leave, then up beside Today.
    await page.getByRole("button", { name: "Customise" }).click();
    const editor = page.getByRole("region", { name: "Customise Home" });
    await editor.getByRole("switch", { name: "Show Countdowns" }).click();
    await editor.getByRole("button", { name: "Move or resize To-dos" }).focus();
    for (const key of [
      ...Array<string>(4).fill("ArrowRight"),
      ...Array<string>(6).fill("ArrowUp"),
    ]) {
      await page.keyboard.press(key);
    }
    await editor.getByRole("button", { name: "Save" }).click();
    await expect(editor).toBeHidden();
    await expect(home.getByRole("region", { name: "Countdowns" })).toHaveCount(0);
    // Today, then To-dos, beside it at the top.
    await expect.poll(() => topRow(home)).toEqual(["Today", "To-dos"]);

    const there = await other.newPage();
    await there.goto("/app");
    const elsewhere = there.getByRole("region", { name: "Home" });
    await expect.poll(() => topRow(elsewhere)).toEqual(["Today", "To-dos"]);
    await expect(elsewhere.getByRole("region", { name: "Countdowns" })).toHaveCount(0);

    // Back to the household's, which shows every card in its own order.
    await page.getByRole("button", { name: "Customise" }).click();
    await editor.getByRole("button", { name: "Use the household's" }).click();
    await expect(editor).toBeHidden();
    await expect(home.getByRole("region", { name: "Countdowns" })).toBeVisible();
    await expect.poll(() => topRow(home)).toEqual(["Today", "Meals"]);
  } finally {
    await page.request.delete("/api/v1/me/dashboard");
    await other.close();
  }
});

test("DASH-2: the household's arrangement, set in Settings, is what a display shows", async ({
  page,
  browser,
}) => {
  const display = await pairDisplay(browser, "Home arrangement E2E");
  try {
    await page.goto("/app/more/settings/household");
    await page.getByRole("switch", { name: "Show Grocery" }).click();
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.getByRole("status")).toHaveText("Saved.");

    const wall = await display.newPage();
    await wall.goto("/display");
    const home = wall.getByRole("region", { name: "Home" });
    await expect(home.getByRole("region", { name: "Today" })).toBeVisible();
    await expect(home.getByRole("region", { name: "Grocery" })).toHaveCount(0);
  } finally {
    // The household's arrangement back to every card, shown.
    await page.goto("/app/more/settings/household");
    await page.getByRole("switch", { name: "Show Grocery" }).click();
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.getByRole("status")).toHaveText("Saved.");
    await display.close();
  }
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  test("DASH-3: Home's quick add offers a choice, each opening its own screen's editor", async ({
    page,
  }) => {
    const choose = async (choice: string) => {
      await page.goto("/app");
      await page.getByRole("button", { name: "Add", exact: true }).click();
      await page.getByRole("dialog", { name: "Add" }).getByRole("button", { name: choice }).click();
    };
    await choose("Event");
    await expect(page).toHaveURL(/\/app\/calendar$/);
    await expect(page.getByRole("dialog", { name: "New event" })).toBeVisible();

    await choose("Meal");
    await expect(page).toHaveURL(/\/app\/meals$/);
    await expect(page.getByRole("dialog", { name: "Add a meal" })).toBeVisible();

    await choose("To-do");
    await expect(page).toHaveURL(/\/app\/todos$/);
    await expect(page.getByRole("textbox", { name: /^Add a to-do/ })).toBeFocused();

    await choose("List item");
    await expect(page).toHaveURL(/\/app\/lists\/[0-9a-f-]+$/);
    // By its label: in the app the field is the combobox of the suggestions under it (#1394).
    await expect(page.getByLabel("Add an item to Grocery")).toBeFocused();

    await choose("Chore");
    await expect(page).toHaveURL(/\/app\/chores$/);
    await expect(page.getByRole("dialog", { name: "New chore" })).toBeVisible();
  });
});
