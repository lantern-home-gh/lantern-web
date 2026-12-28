// display-home.spec.ts: Home on a display on the runtime image: a display opens on Home with the household's cards and
// no Today panel beside it, a display whose home tab is Meals opens on Meals, and the calendar's old address goes on.

import { expect, test } from "@playwright/test";
import { E2E_BASE_URL, expectOnDisplay, pairDisplay } from "./display.ts";
import { E2E_AUTH, householdDay } from "./household.ts";
import { startLocalOrigin } from "./local-origin.ts";
import { cacheSaved } from "./offline-cache.ts";

test("DASH-1, DSP-2: a display opens on Home without the Today panel, and on Meals once that's its home tab", async ({
  browser,
}) => {
  const admin = await browser.newContext({ baseURL: E2E_BASE_URL, storageState: E2E_AUTH.admin });
  const display = await pairDisplay(browser, "Home E2E", { width: 1920, height: 1080 });
  try {
    const wall = await display.newPage();
    await wall.goto("/display");
    const home = wall.getByRole("region", { name: "Home" });
    await expect(home.getByRole("region", { name: "Today" })).toBeVisible();
    await expect(wall.getByRole("link", { name: "Home", exact: true })).toHaveAttribute(
      "aria-current",
      "page",
    );
    // A card opens its screen and stays on the display.
    await home.getByRole("link", { name: "Meals" }).click();
    await expect(wall).toHaveURL(/\/display\/meals$/);
    await expectOnDisplay(wall);

    // From the app's Displays page: the Today panel on, and Meals as the home tab.
    const devices = (await (await admin.request.get("/api/v1/devices")).json()) as {
      id: string;
      name: string;
    }[];
    const device = devices.find((d) => d.name === "Home E2E");
    if (device === undefined) throw new Error("The display is paired.");
    const page = await admin.newPage();
    await page.goto(`/app/displays/${device.id}`);
    await page.getByRole("switch", { name: "Today panel" }).click();
    // A select since #968's layout: eight tabs don't fit a row on a portrait tablet.
    await page.getByLabel("Opens on", { exact: true }).selectOption({ label: "Meals" });
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page).toHaveURL(/\/app\/displays$/);

    await wall.goto("/display");
    // The rail's link: Home's Meals card is a "Meals" link too, and the display shows Home for a moment, from its
    // cached settings, before its new home tab loads.
    const rail = wall.getByRole("navigation", { name: "Sections" });
    await expect(rail.getByRole("link", { name: "Meals", exact: true })).toHaveAttribute(
      "aria-current",
      "page",
    );
    await expect(wall.getByRole("complementary", { name: "Today" })).toBeVisible();
    // Beside every tab but Home, whose cards hold its sections.
    await rail.getByRole("link", { name: "Home", exact: true }).click();
    await expect(wall.getByRole("region", { name: "Home" })).toBeVisible();
    await expect(wall.getByRole("complementary", { name: "Today" })).toHaveCount(0);
  } finally {
    await display.close();
    await admin.close();
  }
});

test("DASH-1: a display's address from when /display was the calendar goes on to the calendar", async ({
  browser,
}) => {
  const display = await pairDisplay(browser, "Home address E2E");
  try {
    const wall = await display.newPage();
    await wall.goto("/display?view=week");
    await expect(wall).toHaveURL(/\/display\/calendar\?view=week$/);
    await expect(wall.getByRole("button", { name: "Previous week" })).toBeVisible();
  } finally {
    await display.close();
  }
});

// DASH's acceptance: what a phone adds reaches the wall's Home as fast as it reaches the wall's lists.
test("DASH-1: an item added to the grocery list on a phone appears on a display's Home within 2 seconds", async ({
  browser,
}) => {
  const phone = await browser.newContext({ baseURL: E2E_BASE_URL, storageState: E2E_AUTH.admin });
  const display = await pairDisplay(browser, "Home grocery E2E", { width: 1920, height: 1080 });
  const board = async () =>
    (
      (await (await phone.request.get("/api/v1/lists")).json()) as {
        id: string;
        isDefaultGrocery: boolean;
        items: { id: string; text: string; checked: boolean }[];
      }[]
    ).find((list) => list.isDefaultGrocery);
  const grocery = await board();
  if (grocery === undefined) throw new Error("The household has a Grocery list.");
  let added: string | undefined;
  try {
    const wall = await display.newPage();
    await wall.goto("/display");
    const card = wall
      .getByRole("region", { name: "Home" })
      .getByRole("region", { name: "Grocery" });
    await expect(card).toBeVisible();
    const before = grocery.items.filter((item) => !item.checked).length;
    const response = await phone.request.post(`/api/v1/lists/${grocery.id}/items`, {
      data: { text: "E2E oat milk" },
    });
    expect(response.status(), await response.text()).toBe(201);
    added = ((await response.json()) as { id: string }).id;
    // The count's own pill, by its whole text: in the card's text it runs into the title before it and the first item
    // after it ("Grocery1 itemE2E oat milk"), so no word boundary holds there.
    await expect(card.getByText(/^\d+ items?$/)).toHaveText(
      new RegExp(`^${String(before + 1)} items?$`),
      { timeout: 2_000 },
    );
  } finally {
    if (added !== undefined) {
      await phone.request.delete(`/api/v1/lists/${grocery.id}/items/${added}`);
    }
    await display.close();
    await phone.close();
  }
});

// DASH's acceptance: Home reads what the shell keeps cached, so with no signal it still shows the day.
test("DASH-3: with the network gone, a display's Home still shows today's events, meals, and to-dos", async ({
  browser,
  baseURL,
}) => {
  test.skip(
    process.env.PLAYWRIGHT_WS_ENDPOINT === undefined,
    "Needs the remote browser, whose localhost reaches this process.",
  );
  test.setTimeout(120_000);
  const origin = await startLocalOrigin(baseURL ?? "");
  const admin = await browser.newContext({ baseURL: E2E_BASE_URL, storageState: E2E_AUTH.admin });
  const ok = async (response: Awaited<ReturnType<typeof admin.request.post>>) => {
    expect(response.status(), await response.text()).toBe(201);
    return ((await response.json()) as { id: string }).id;
  };
  const event = await ok(
    await admin.request.post("/api/v1/events", {
      data: {
        title: "Recycling E2E",
        when: { allDay: true, startDate: householdDay(0), endDate: householdDay(1) },
        memberIds: [],
      },
    }),
  );
  const slots = (await (await admin.request.get("/api/v1/meal-slots")).json()) as {
    id: string;
    kind: string;
  }[];
  const meal = await ok(
    await admin.request.post("/api/v1/meal-entries", {
      data: {
        date: householdDay(0),
        slotId: slots.find((slot) => slot.kind === "dinner")?.id,
        freeText: "Shepherd's pie E2E",
      },
    }),
  );
  const list = await ok(
    await admin.request.post("/api/v1/lists", {
      data: { name: "Wall jobs E2E", color: "teal", icon: "✅", type: "todo" },
    }),
  );
  await ok(
    await admin.request.post(`/api/v1/lists/${list}/items`, {
      data: { text: "Water the plants E2E", dueDate: householdDay(0) },
    }),
  );
  const paired = await pairDisplay(browser, "Home offline E2E", { width: 1920, height: 1080 });
  const context = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
  try {
    await context.addCookies(
      (await paired.cookies()).map((cookie) => ({ ...cookie, domain: "localhost", secure: false })),
    );
    const page = await context.newPage();
    await page.goto(`${origin.url}/display`);
    const home = page.getByRole("region", { name: "Home" });
    const shows = async () => {
      await expect(home.getByRole("region", { name: "Today" })).toContainText("Recycling E2E", {
        timeout: 30_000,
      });
      await expect(home.getByRole("region", { name: "Meals" })).toContainText("Shepherd's pie E2E");
      await expect(home.getByRole("region", { name: "To-dos" })).toContainText(
        "Water the plants E2E",
      );
    };
    await shows();
    await page.evaluate("navigator.serviceWorker.ready.then(() => true)");
    await expect.poll(() => cacheSaved(page, "Water the plants E2E")).toBe(true);

    // The signal goes, and the display reloads with none: Home comes back from the offline cache.
    origin.setReachable(false);
    await expect(page.getByRole("status").filter({ hasText: /^Offline/ })).toBeVisible({
      timeout: 15_000,
    });
    await page.reload();
    await shows();
  } finally {
    await admin.request.delete(`/api/v1/events/${event}`);
    await admin.request.delete(`/api/v1/meal-entries/${meal}`);
    await admin.request.delete(`/api/v1/lists/${list}`);
    await context.close();
    await paired.close();
    await admin.close();
    await origin.stop();
  }
});

test("DASH-3: a display's Home follows the header's member chips, and its quick add asks for a PIN where the screen does", async ({
  browser,
}) => {
  const admin = await browser.newContext({ baseURL: E2E_BASE_URL, storageState: E2E_AUTH.admin });
  const members = (await (await admin.request.get("/api/v1/members")).json()) as {
    id: string;
    name: string;
  }[];
  const [first, second] = members;
  if (first === undefined || second === undefined) {
    throw new Error("The household has two members.");
  }
  const created = await admin.request.post("/api/v1/lists", {
    data: { name: "Chip jobs E2E", color: "teal", icon: "✅", type: "todo" },
  });
  expect(created.status(), await created.text()).toBe(201);
  const list = (await created.json()) as { id: string };
  const display = await pairDisplay(browser, "Home chips E2E", { width: 1920, height: 1080 });
  try {
    for (const [text, member] of [
      ["Feed the cat E2E", first],
      ["Pack the bag E2E", second],
    ] as const) {
      const added = await admin.request.post(`/api/v1/lists/${list.id}/items`, {
        data: { text, dueDate: householdDay(0), assigneeIds: [member.id] },
      });
      expect(added.status(), await added.text()).toBe(201);
    }
    const wall = await display.newPage();
    await wall.goto("/display");
    const todos = wall
      .getByRole("region", { name: "Home" })
      .getByRole("region", { name: "To-dos" });
    await expect(todos).toContainText("Pack the bag E2E");
    // The second member's chip turned off: their to-do goes, the first's stays.
    await wall
      .getByRole("group", { name: "Members" })
      .getByRole("button", { name: second.name })
      .click();
    await expect(todos).not.toContainText("Pack the bag E2E");
    await expect(todos).toContainText("Feed the cat E2E");

    // A display plans meals only after a PIN, so the meal editor asks for one first.
    await wall.getByRole("button", { name: "Add", exact: true }).click();
    await wall.getByRole("dialog", { name: "Add" }).getByRole("button", { name: "Meal" }).click();
    await expect(wall).toHaveURL(/\/display\/meals/);
    await expect(wall.getByRole("dialog", { name: "Who's unlocking?" })).toBeVisible();
    await expectOnDisplay(wall);
  } finally {
    await admin.request.delete(`/api/v1/lists/${list.id}`);
    await display.close();
    await admin.close();
  }
});
