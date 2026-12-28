// display-layout.spec.ts: the display's layout at the four sizes on the runtime image: the rail or the bottom bar,
// nothing overflowing, and 56 px targets.

// Nothing overflows the viewport (with a long dinner in the header's meals chip), the main targets are fully on screen,
// and every control in the chrome, on the keyboard, and on the Meals and Lists tabs is at least 56 px. The 10-inch
// sizes (under 1400 px wide) open on the schedule, the others on the week.

import { expect, test, type Page } from "@playwright/test";
import { E2E_BASE_URL, pairDisplay } from "./display.ts";
import { E2E_AUTH, householdDay } from "./household.ts";

const SIZES = [
  { width: 1280, height: 800 },
  { width: 1920, height: 1080 },
  { width: 2560, height: 1440 },
  { width: 1080, height: 1920 },
] as const;

/**
 * The smallest a target may measure: 56 px, less a hundredth for subpixel layout, which measured a 56 px control at
 * 55.99999 on some days at 2560×1440 and 1080×1920, depending on what else was on screen (#1282).
 */
const MIN_TARGET = 56 - 0.01;

/**
 * The targets every size must show whole, for the view the size opens on.
 *
 * @param view - The default view.
 * @returns The targets' accessible names.
 */
function targets(view: "week" | "schedule"): string[] {
  const paging = view === "week" ? ["Previous week", "Next week"] : ["Previous days", "Next days"];
  return ["Calendar", "Today", ...paging, "Add event"];
}

/**
 * A target's box, which must sit inside the viewport and meet the 56 px minimum.
 *
 * @param page - The display.
 * @param name - The target's accessible name.
 * @param size - The viewport.
 * @param size.width - Its width.
 * @param size.height - Its height.
 */
async function expectTarget(page: Page, name: string, size: { width: number; height: number }) {
  const locator = page.getByRole(name === "Calendar" ? "link" : "button", { name, exact: true });
  await expect(locator).toBeVisible();
  const box = await locator.boundingBox();
  expect(box, name).not.toBeNull();
  if (box === null) return;
  expect(box.width, `${name} width`).toBeGreaterThanOrEqual(MIN_TARGET);
  expect(box.height, `${name} height`).toBeGreaterThanOrEqual(MIN_TARGET);
  expect(box.x, `${name} x`).toBeGreaterThanOrEqual(0);
  expect(box.y, `${name} y`).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width, `${name} right`).toBeLessThanOrEqual(size.width);
  expect(box.y + box.height, `${name} bottom`).toBeLessThanOrEqual(size.height);
}

// Today's meals sit in the header (MEAL-5): a dinner with a long name, which the chip has to truncate to fit.
const DINNER = "Slow-roasted shoulder of lamb with rosemary potatoes E2E";
let dinnerId = "";

test.beforeAll(async ({ browser }) => {
  const admin = await browser.newContext({ baseURL: E2E_BASE_URL, storageState: E2E_AUTH.admin });
  const slots = (await (await admin.request.get("/api/v1/meal-slots")).json()) as {
    id: string;
    kind: string;
  }[];
  const planned = await admin.request.post("/api/v1/meal-entries", {
    data: {
      date: householdDay(),
      slotId: slots.find((slot) => slot.kind === "dinner")?.id,
      freeText: DINNER,
    },
  });
  expect(planned.status(), await planned.text()).toBe(201);
  dinnerId = ((await planned.json()) as { id: string }).id;
  await admin.close();
});

test.afterAll(async ({ browser }) => {
  const admin = await browser.newContext({ baseURL: E2E_BASE_URL, storageState: E2E_AUTH.admin });
  if (dinnerId !== "") await admin.request.delete(`/api/v1/meal-entries/${dinnerId}`);
  await admin.close();
});

for (const size of SIZES) {
  test(`fits ${String(size.width)}×${String(size.height)}`, async ({ browser }) => {
    const context = await pairDisplay(browser, `Layout ${String(size.width)}`, size);
    const page = await context.newPage();
    await page.goto("/display/calendar");
    await expect(page.getByRole("region", { name: "Calendar" })).toBeVisible();
    await expect(
      page.getByRole("button", { name: `Tonight: ${DINNER}, 1 meal today` }),
    ).toBeVisible();
    await expect(page.getByRole("navigation", { name: "Sections" })).toBeVisible();

    // A string expression: the E2E tsconfig has no DOM types.
    const overflowX = await page.evaluate<number>(
      "document.documentElement.scrollWidth - document.documentElement.clientWidth",
    );
    const overflowY = await page.evaluate<number>(
      "document.documentElement.scrollHeight - document.documentElement.clientHeight",
    );
    expect({ x: overflowX, y: overflowY }).toEqual({ x: 0, y: 0 });
    const view = size.width < 1400 ? "schedule" : "week";
    await expect(
      page
        .getByRole("group", { name: "View" })
        .getByRole("button", { name: view === "week" ? "Week" : "Schedule", exact: true }),
    ).toHaveAttribute("aria-pressed", "true");
    for (const name of targets(view)) await expectTarget(page, name, size);
    // The lock and sleep (DSP-4, DSP-7) at every size: the rail's foot in landscape, the header's end in portrait.
    await expectTarget(page, "Sleep", size);
    await expectTarget(page, "Unlock with a PIN", size);
    // Every other control in the chrome too (the view switcher, the member chips, the rail's footer): shadcn's controls
    // are 36 px (54 at the display's scale), and only the display surface's touch sizes take them to 56 (globals.css).
    for (const control of await page.locator('nav a, nav button, [role="group"] button').all()) {
      const box = await control.boundingBox();
      if (box === null) continue;
      const label =
        (await control.getAttribute("aria-label")) ?? (await control.textContent()) ?? "";
      expect(box.width, `${label} width`).toBeGreaterThanOrEqual(MIN_TARGET);
      expect(box.height, `${label} height`).toBeGreaterThanOrEqual(MIN_TARGET);
    }

    // The toolbar fits the calendar: the view switcher ends inside it, and the range reads in full. Neither failure
    // reaches the page's scroll width, so the overflow check above can't see them: Maia's wider controls once pushed
    // the switcher into a portrait display's gutter and squeezed the range out of the row.
    const region = await page.getByRole("region", { name: "Calendar" }).boundingBox();
    const switcher = await page.getByRole("group", { name: "View" }).boundingBox();
    expect(region).not.toBeNull();
    expect(switcher).not.toBeNull();
    if (region !== null && switcher !== null) {
      expect(switcher.x + switcher.width, "view switcher right").toBeLessThanOrEqual(
        region.x + region.width + 0.5,
      );
    }
    const range = await page.evaluate<{ text: string; clipped: boolean }>(
      `(() => { const range = document.querySelector('section[aria-label="Calendar"] h2');
        return { text: range?.textContent ?? "", clipped: range === null || range.scrollWidth > range.clientWidth }; })()`,
    );
    expect(range.text, "range").not.toBe("");
    expect(range.clipped, `range "${range.text}" cut short`).toBe(false);

    // Today is on screen: the current-time line sits in today's column, or today's date is marked.
    if (view === "week") await expect(page.getByTestId("current-time")).toBeVisible();
    else await expect(page.locator('[aria-current="date"]')).toBeVisible();

    // The keyboard's keys (LST-4), once a field is tapped: every one a 56 px target, all on screen.
    await page.getByRole("button", { name: "Add event" }).click();
    await page.getByRole("dialog", { name: "New event" }).getByLabel("Title").click();
    const keys = page.getByRole("group", { name: "Keyboard" }).getByRole("button");
    await expect(keys.first()).toBeVisible();
    for (const key of await keys.all()) {
      const box = await key.boundingBox();
      const label = (await key.getAttribute("aria-label")) ?? (await key.textContent()) ?? "";
      expect(box, label).not.toBeNull();
      if (box === null) continue;
      expect(box.width, `key ${label} width`).toBeGreaterThanOrEqual(MIN_TARGET);
      expect(box.height, `key ${label} height`).toBeGreaterThanOrEqual(MIN_TARGET);
      expect(box.x + box.width, `key ${label} right`).toBeLessThanOrEqual(size.width);
      expect(box.y + box.height, `key ${label} bottom`).toBeLessThanOrEqual(size.height);
    }

    // The Meals tab: nothing overflows, and its paging and Week | Recipes are 56 px targets on screen.
    await page.goto("/display/meals");
    await expect(page.getByRole("group", { name: "Meals view" })).toBeVisible();
    expect(
      await page.evaluate<number>(
        "document.documentElement.scrollWidth - document.documentElement.clientWidth",
      ),
    ).toBe(0);
    for (const control of await page
      .locator(
        'button[aria-label="Last week"], button[aria-label="Next week"], [role="group"][aria-label="Meals view"] button',
      )
      .all()) {
      const box = await control.boundingBox();
      if (box === null) continue;
      const label =
        (await control.getAttribute("aria-label")) ?? (await control.textContent()) ?? "";
      expect(box.width, `${label} width`).toBeGreaterThanOrEqual(MIN_TARGET);
      expect(box.height, `${label} height`).toBeGreaterThanOrEqual(MIN_TARGET);
    }

    // The Lists tab: nothing overflows, and its chips and quick-add buttons are 56 px targets on screen.
    await page.goto("/display/lists");
    await expect(page.getByRole("region", { name: "Grocery" })).toBeVisible();
    expect(
      await page.evaluate<number>(
        "document.documentElement.scrollWidth - document.documentElement.clientWidth",
      ),
    ).toBe(0);
    for (const control of await page
      .locator('[role="group"][aria-label="Lists"] button, button[aria-label^="Add"]')
      .all()) {
      const box = await control.boundingBox();
      if (box === null) continue;
      const label =
        (await control.getAttribute("aria-label")) ?? (await control.textContent()) ?? "";
      expect(box.width, `${label} width`).toBeGreaterThanOrEqual(MIN_TARGET);
      expect(box.height, `${label} height`).toBeGreaterThanOrEqual(MIN_TARGET);
    }
    await context.close();
  });
}
