// week-view.spec.ts: the week view on the runtime image: events from the API in the right columns, paging and Today,
// a member filter chip hiding that member's events, and the grid fitting a desktop screen without scrolling.

// The week view is `?view=week`; the phone opens on the schedule.

import { expect, test, type Page } from "@playwright/test";
import { E2E_AUTH } from "./household.ts";

test.use({ storageState: E2E_AUTH.admin });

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

test("events appear in their columns, paging and Today work, and a chip hides a member", async ({
  page,
}) => {
  await page.goto("/app");
  await expect(page.getByRole("navigation", { name: "Sections" })).toBeVisible();
  const members = (await (await page.request.get("/api/v1/members")).json()) as {
    id: string;
    name: string;
  }[];
  const admin = members[0];
  if (admin === undefined) throw new Error("No members.");

  // A fixed week far from today, so the test is the same whenever it runs.
  const ids = await Promise.all([
    createEvent(page, {
      title: "Dentist E2E",
      when: {
        allDay: false,
        start: "2031-03-11T10:00:00Z",
        end: "2031-03-11T11:00:00Z",
        tzid: "UTC",
      },
      memberIds: [admin.id],
    }),
    createEvent(page, {
      title: "Half term E2E",
      when: { allDay: true, startDate: "2031-03-13", endDate: "2031-03-15" },
      memberIds: [],
    }),
  ]);

  await page.goto("/app?date=2031-03-12&view=week");
  const dentist = page.getByRole("button", { name: "Dentist E2E" });
  await expect(dentist).toBeVisible();
  // The column it sits in is the 11th.
  await expect(dentist.locator("xpath=ancestor::*[@data-day]")).toHaveAttribute(
    "data-day",
    "2031-03-11",
  );
  await expect(
    page.getByRole("list", { name: "All day" }).getByRole("button", { name: "Half term E2E" }),
  ).toBeVisible();

  await page.getByRole("button", { name: "Next week" }).click();
  // The week's first day depends on the household's week start; a week on is between the 13th and the 19th.
  await expect(page).toHaveURL(/date=2031-03-1[3-9]/);
  await expect(dentist).toHaveCount(0);
  await page.getByRole("button", { name: "Previous week" }).click();
  await expect(dentist).toBeVisible();

  await page.getByRole("button", { name: "Today" }).click();
  await expect(page).not.toHaveURL(/date=/);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();

  await page.goto("/app?date=2031-03-12&view=week");
  await expect(dentist).toBeVisible();
  // Turning the admin's chip off hides their event; the all-day event has no members and hides too.
  await page
    .getByRole("group", { name: "Members" })
    .getByRole("button", { name: admin.name })
    .click();
  await expect(page).toHaveURL(/members=/);
  await expect(dentist).toHaveCount(0);

  for (const id of ids) {
    await page.request.delete(`/api/v1/events/${id}`);
  }
});

// #1528: the grid used to fit the household's hours (07:00 to 21:00) but stay a whole day tall, so it still scrolled and
// an event at 05:30 waited above the screen. Now it shows only the hours it needs, the early event's included.
test("CAL-8: at 1280×800 the week grid fits the screen without scrolling, an early event widening it", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/app");
  await expect(page.getByRole("navigation", { name: "Sections" })).toBeVisible();
  // The household's zone is Europe/London, on GMT until the 30th, so 05:30Z is 05:30 on its clock.
  const id = await createEvent(page, {
    title: "Early swim E2E",
    when: {
      allDay: false,
      start: "2031-03-18T05:30:00Z",
      end: "2031-03-18T06:15:00Z",
      tzid: "Europe/London",
    },
    memberIds: [],
  });

  await page.goto("/app/calendar?view=week&date=2031-03-18");
  const swim = page.getByRole("button", { name: "Early swim E2E" });
  await expect(swim).toBeInViewport();
  // How far the grid's scroller could scroll: nothing, once its hours fit.
  await expect
    .poll(() =>
      page.evaluate<number>(
        `(() => {
          const grid = document.querySelector('[data-testid="time-grid"]');
          return grid === null ? -1 : grid.scrollHeight - grid.clientHeight;
        })()`,
      ),
    )
    .toBe(0);

  await page.request.delete(`/api/v1/events/${id}`);
});
