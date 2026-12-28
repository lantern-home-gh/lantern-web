// calendars.spec.ts: calendars on the runtime image: one added with a usual member, the hidden Meals calendar, and
// dated to-dos.

// A calendar added with a usual member colours its events and can be renamed and deleted; the hidden Meals calendar,
// once shown, puts the plan on the calendar; and dated to-dos show on their days, open their list, and leave once
// checked.

import { expect, test } from "@playwright/test";
import { E2E_AUTH } from "./household.ts";

test.use({ storageState: E2E_AUTH.admin });

test("a new calendar's usual member colours its events", async ({ page }) => {
  await page.goto("/app/more/settings/calendars");
  await expect(page.getByRole("heading", { name: "Calendars", level: 1 })).toBeVisible();
  await expect(page.getByRole("main").getByRole("link", { name: /Family/ })).toBeVisible();

  await page.getByRole("button", { name: "Add a calendar" }).click();
  await expect(page).toHaveURL(/\/app\/more\/settings\/calendars\/new$/);
  await page.getByLabel("Name", { exact: true }).fill("Clubs E2E");
  await page.getByRole("radio", { name: "Lavender" }).check();
  // Kit, the child, is "sky".
  await page
    .getByRole("group", { name: "Usual members" })
    .getByRole("button", { name: "Kit" })
    .click();
  await page.getByRole("button", { name: "Add calendar" }).click();
  await expect(page).toHaveURL(/\/app\/more\/settings\/calendars$/);
  const row = page.getByRole("link", { name: /Clubs E2E/ });
  await expect(row).toContainText("1 usual member");

  const calendars = (await (await page.request.get("/api/v1/calendars")).json()) as {
    id: string;
    name: string;
  }[];
  const clubs = calendars.find((calendar) => calendar.name === "Clubs E2E");
  if (clubs === undefined) throw new Error("The calendar wasn't created.");
  const created = await page.request.post("/api/v1/events", {
    data: {
      title: "Judo E2E",
      calendarId: clubs.id,
      when: {
        allDay: false,
        start: "2031-08-05T10:00:00Z",
        end: "2031-08-05T11:00:00Z",
        tzid: "UTC",
      },
    },
  });
  expect(created.status(), await created.text()).toBe(201);

  await page.goto("/app?date=2031-08-05");
  const block = page.getByRole("button", { name: "Judo E2E" });
  await expect(block).toBeVisible();
  await expect(block).toHaveAttribute("style", /member-sky/);

  // The editor offers the calendar now that there are two.
  await page.getByRole("button", { name: "Add event" }).click();
  const editor = page.getByRole("dialog", { name: "New event" });
  await expect(editor.getByLabel("Calendar")).toBeVisible();
  await editor.getByRole("button", { name: "Cancel" }).click();

  // Renamed, then deleted with its events.
  await page.goto(`/app/more/settings/calendars/${clubs.id}`);
  await page.getByLabel("Name", { exact: true }).fill("Clubs E2E renamed");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("link", { name: /Clubs E2E renamed/ })).toBeVisible();
  await page.getByRole("link", { name: /Clubs E2E renamed/ }).click();
  await page.getByRole("button", { name: "Delete calendar" }).click();
  const dialog = page.getByRole("alertdialog", { name: "Delete this calendar?" });
  await dialog.getByRole("button", { name: "Delete calendar" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole("link", { name: /Clubs E2E/ })).toHaveCount(0);
  await page.goto("/app?date=2031-08-05");
  await expect(page.getByRole("region", { name: "Calendar" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Judo E2E" })).toHaveCount(0);
});

test("MEAL-5: turning on the Meals calendar shows dinners on the calendar, and Open in Meals opens that week", async ({
  page,
}) => {
  // A week in 2033 no other test plans in.
  const slots = (await (await page.request.get("/api/v1/meal-slots")).json()) as {
    id: string;
    kind: string;
  }[];
  const planned = await page.request.post("/api/v1/meal-entries", {
    data: {
      date: "2033-06-15",
      slotId: slots.find((slot) => slot.kind === "dinner")?.id,
      freeText: "Paella E2E",
    },
  });
  expect(planned.status(), await planned.text()).toBe(201);
  const entry = (await planned.json()) as { id: string };
  const calendars = (await (await page.request.get("/api/v1/calendars")).json()) as {
    id: string;
    kind: string;
  }[];
  const meals = calendars.find((calendar) => calendar.kind === "meals");
  if (meals === undefined) throw new Error("Setup made no Meals calendar.");
  try {
    await page.goto("/app?date=2033-06-15&view=week");
    await expect(page.getByRole("region", { name: "Calendar" })).toBeVisible();
    await expect(page.getByRole("button", { name: /Paella E2E/ })).toHaveCount(0);

    // Shown from Settings → Calendars, where it can only be shown or hidden.
    await page.goto("/app/more/settings/calendars");
    await page.getByRole("main").getByRole("link", { name: /Meals/ }).click();
    await page.getByRole("switch", { name: "Show on the calendar" }).click();
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page).toHaveURL(/\/app\/more\/settings\/calendars$/);

    await page.goto("/app?date=2033-06-15&view=week");
    await page.getByRole("button", { name: /Dinner: Paella E2E/ }).click();
    const detail = page.getByRole("dialog", { name: "Dinner: Paella E2E" });
    await expect(detail.getByRole("button", { name: "Edit" })).toHaveCount(0);
    await detail.getByRole("button", { name: "Open in Meals" }).click();
    await expect(page).toHaveURL(/\/app\/meals\?date=2033-06-15$/);
    await expect(page.getByText("Paella E2E")).toBeVisible();
  } finally {
    await page.request.patch(`/api/v1/calendars/${meals.id}`, { data: { visible: false } });
    await page.request.delete(`/api/v1/meal-entries/${entry.id}`);
  }
});

test("LST-8: a dated to-do shows on its calendar day, Open list opens its list, and checking it takes it off", async ({
  page,
}) => {
  // A week in 2033 no other test dates anything in.
  const created = await page.request.post("/api/v1/lists", {
    data: { name: "Calendar jobs E2E", color: "teal", icon: "✅", type: "todo" },
  });
  expect(created.status(), await created.text()).toBe(201);
  const list = (await created.json()) as { id: string };
  try {
    const added = await page.request.post(`/api/v1/lists/${list.id}/items`, {
      data: { text: "Service the boiler E2E", dueDate: "2033-07-20" },
    });
    expect(added.status(), await added.text()).toBe(201);
    const item = (await added.json()) as { id: string };

    // The To-dos calendar is shown from the start.
    await page.goto("/app?date=2033-07-20&view=week");
    await page.getByRole("button", { name: /Service the boiler E2E/ }).click();
    const detail = page.getByRole("dialog", { name: "Service the boiler E2E" });
    await expect(detail.getByRole("button", { name: "Edit" })).toHaveCount(0);
    await detail.getByRole("button", { name: "Open list" }).click();
    await expect(page).toHaveURL(new RegExp(`/app/todos/${list.id}\\?member=everyone$`));

    // Checked, it leaves the calendar.
    const checked = await page.request.patch(`/api/v1/lists/${list.id}/items/${item.id}`, {
      data: { checked: true },
    });
    expect(checked.status(), await checked.text()).toBe(200);
    await page.goto("/app?date=2033-07-20&view=week");
    await expect(page.getByRole("region", { name: "Calendar" })).toBeVisible();
    await expect(page.getByRole("button", { name: /Service the boiler E2E/ })).toHaveCount(0);
  } finally {
    await page.request.delete(`/api/v1/lists/${list.id}`);
  }
});
