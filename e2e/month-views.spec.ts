// month-views.spec.ts: the month and multi-week views on the runtime image, in the app and on the display, and SPEC
// Section 12's month of 500 events.

// The month view shows a multi-day bar across its days and as many pills a day as its cell fits, with "+N more" opening
// the day view, and pages by month; the multi-week view shows its rows and pages by them. The last test is the SPEC Section 12
// target: a month of 500 events renders in under 300 ms, measured in the browser from the click to the painted grid.

import { expect, test, type Page } from "@playwright/test";
import { pairDisplay } from "./display.ts";
import { E2E_AUTH } from "./household.ts";

// October 2031: the 8th is a Wednesday.
const DAY = "2031-10-08";
// Ten hour-long slots on DAY, more than a day's cell fits at any desktop size.
const SLOTS = [8, 9, 10, 11, 12, 13, 14, 15, 16, 17];

/**
 * Creates an event through the API from the page's session.
 *
 * @param page - The signed-in page.
 * @param body - The event.
 * @returns The created event's id.
 */
async function createEvent(page: Page, body: Record<string, unknown>): Promise<string> {
  const response = await page.request.post("/api/v1/events", { data: body });
  expect(response.status(), await response.text()).toBe(201);
  return ((await response.json()) as { id: string }).id;
}

/**
 * A timed event on a day.
 *
 * @param day - The day.
 * @param hour - The start hour, UTC; it lasts an hour.
 * @param title - The title.
 * @returns The body.
 */
function timed(day: string, hour: number, title: string): Record<string, unknown> {
  const h = String(hour).padStart(2, "0");
  const next = String(hour + 1).padStart(2, "0");
  return {
    title,
    when: { allDay: false, start: `${day}T${h}:00:00Z`, end: `${day}T${next}:00:00Z`, tzid: "UTC" },
  };
}

test.describe("CAL-1: Month and multi-week views", () => {
  test.use({ storageState: E2E_AUTH.admin });

  test("the month shows bars and pills with a more-count that opens the day, and pages by month", async ({
    page,
  }) => {
    const ids = [
      await createEvent(page, {
        title: "Camp E2E",
        when: { allDay: true, startDate: "2031-10-07", endDate: "2031-10-10" },
      }),
      ...(await Promise.all(
        SLOTS.map((hour) => createEvent(page, timed(DAY, hour, `Slot ${String(hour)} E2E`))),
      )),
    ];

    await page.goto(`/app?date=${DAY}&view=month`);
    await expect(page.getByRole("heading", { name: "October 2031", level: 1 })).toBeVisible();
    const camp = page.getByRole("button", { name: "Camp E2E" });
    await expect(camp).toHaveCount(1);
    // The bar spans three columns: Tuesday to Thursday of a Monday-first week (React writes grid-area).
    await expect(camp.locator("xpath=ancestor::*[@data-pill]")).toHaveAttribute(
      "style",
      /grid-area: \d+ \/ 2 \/ auto \/ 5|grid-column: 2 \/ 5/,
    );
    // As many lanes as the day's cell fits (#1333), maybe only the bar's: the slots that fit show, and the rest wait
    // behind "+N more", which counts exactly the slots not shown. Ten slots overflow a cell at any desktop size.
    // Its name goes on to name the day ("+2 more events on Wednesday, 8 October 2031", #1481); its text is "+2 more".
    const more = page.getByRole("button", { name: /^\+\d+ more/ });
    await expect(more).toBeVisible();
    const hidden = Number(/\d+/.exec((await more.textContent()) ?? "")?.[0] ?? "0");
    let shown = 0;
    for (const hour of SLOTS) {
      shown += await page.getByRole("button", { name: `Slot ${String(hour)} E2E` }).count();
    }
    expect(hidden).toBeGreaterThan(0);
    expect(shown + hidden).toBe(SLOTS.length);
    await more.click();
    await expect(page).toHaveURL(/view=day/);
    await expect(page).toHaveURL(new RegExp(`date=${DAY}`));
    await expect(page.getByRole("button", { name: "Slot 17 E2E" })).toBeVisible();

    await page.goto(`/app?date=${DAY}&view=month`);
    await page.getByRole("button", { name: "Next month" }).click();
    await expect(page).toHaveURL(/date=2031-11-01/);
    await expect(page.getByRole("heading", { name: "November 2031", level: 1 })).toBeVisible();
    await expect(camp).toHaveCount(0);
    await page.getByRole("button", { name: "Previous month" }).click();
    await expect(camp).toHaveCount(1);
    // A date number opens that day.
    await page.locator('[data-day="2031-10-09"]').getByRole("button").click();
    await expect(page).toHaveURL(/view=day.*date=2031-10-09|date=2031-10-09.*view=day/);

    for (const id of ids) await page.request.delete(`/api/v1/events/${id}`);
  });

  test("the multi-week view shows its rows and pages by them, on the phone and the display", async ({
    browser,
    page,
  }) => {
    await page.goto(`/app?date=${DAY}&view=multiweek`);
    await expect(page.locator("[data-week]")).toHaveCount(3);
    await page.getByRole("group", { name: "Weeks" }).getByRole("button", { name: "4" }).click();
    await expect(page).toHaveURL(/weeks=4/);
    await expect(page.locator("[data-week]")).toHaveCount(4);
    await page.getByRole("button", { name: "Next weeks" }).click();
    // Four weeks on from the week of the 8th (Monday the 6th; the household's week starts on Monday).
    await expect(page).toHaveURL(/date=2031-11-03/);

    const context = await pairDisplay(browser, "Month E2E");
    const display = await context.newPage();
    await display.goto(`/display?date=${DAY}&view=month`);
    await expect(display.locator('[data-month="2031-10"]')).toBeVisible();
    await display
      .getByRole("group", { name: "View" })
      .getByRole("button", { name: "Multi-week" })
      .click();
    await expect(display).toHaveURL(/view=multiweek/);
    await expect(display.locator("[data-week]")).toHaveCount(3);
    await context.close();
  });

  test("SPEC 12: a month of 500 events renders in under 300 ms", async ({ page }) => {
    test.setTimeout(180_000);
    // March 2032, far from the other tests' months: about 16 events a day.
    const bodies = Array.from({ length: 500 }, (_, index) => {
      const day = String((index % 31) + 1).padStart(2, "0");
      return timed(
        `2032-03-${day}`,
        6 + (Math.floor(index / 31) % 12),
        `Load ${String(index)} E2E`,
      );
    });
    const ids: string[] = [];
    for (let start = 0; start < bodies.length; start += 25) {
      ids.push(
        ...(await Promise.all(
          bodies.slice(start, start + 25).map((body) => createEvent(page, body)),
        )),
      );
    }

    await page.goto("/app?date=2032-03-15&view=month");
    await expect(page.locator('[data-month="2032-03"] [data-pill]').first()).toBeVisible();
    // How many pills March shows depends on how many lanes a day fits at this size (#1333); the timed render below
    // waits for as many again.
    const pills = await page.locator('[data-month="2032-03"] [data-pill]').count();
    // Warm: April is fetched, then March comes back from the cache, so the time is the render alone.
    await page.getByRole("button", { name: "Next month" }).click();
    await expect(page.locator('[data-month="2032-04"]')).toBeVisible();
    const elapsed = await page.evaluate<number>(`new Promise((resolve) => {
      const button = Array.from(document.querySelectorAll("button")).find(
        (candidate) => candidate.getAttribute("aria-label") === "Previous month",
      );
      const started = performance.now();
      button.click();
      const check = () => {
        const grid = document.querySelector('[data-month="2032-03"]');
        if (grid !== null && grid.querySelectorAll("[data-pill]").length >= ${String(pills)}) {
          resolve(performance.now() - started);
        } else {
          requestAnimationFrame(check);
        }
      };
      requestAnimationFrame(check);
    })`);
    console.log(`Month view with 500 events: ${elapsed.toFixed(0)} ms`);
    expect(elapsed).toBeLessThan(300);

    for (let start = 0; start < ids.length; start += 25) {
      await Promise.all(
        ids.slice(start, start + 25).map((id) => page.request.delete(`/api/v1/events/${id}`)),
      );
    }
  });
});
