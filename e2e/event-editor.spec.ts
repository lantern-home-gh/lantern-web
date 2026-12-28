// event-editor.spec.ts: SPEC Section 13, "creating an event", on the runtime image: an admin creates an event
// from the quick-add button, sees it on the grid and in its detail, edits its title, and deletes it.

// Deleting a repeating event asks which repeats should go, and the question starts on "This event only" each time.

import { expect, test } from "@playwright/test";
import { E2E_AUTH } from "./household.ts";

test.use({ storageState: E2E_AUTH.admin });

test("create, edit, and delete an event from the app", async ({ page }) => {
  await page.goto("/app?date=2031-05-07&view=week");
  await expect(page.getByRole("region", { name: "Calendar" })).toBeVisible();

  await page.getByRole("button", { name: "Add event" }).click();
  const editor = page.getByRole("dialog", { name: "New event" });
  await editor.getByLabel("Title").fill("Picnic E2E");
  await editor.getByLabel("Starts").fill("2031-05-07");
  await editor.getByLabel("Start time").fill("12:00");
  await editor.getByLabel("Ends").fill("2031-05-07");
  await editor.getByLabel("End time").fill("13:30");
  await editor.getByLabel("Location").fill("The park");
  await editor.getByRole("button", { name: "Save" }).click();
  await expect(editor).toBeHidden();

  const block = page.getByRole("button", { name: "Picnic E2E" });
  await expect(block).toBeVisible();
  await expect(block.locator("xpath=ancestor::*[@data-day]")).toHaveAttribute(
    "data-day",
    "2031-05-07",
  );

  await block.click();
  const detail = page.getByRole("dialog", { name: "Picnic E2E" });
  await expect(detail.getByRole("link", { name: "The park" })).toHaveAttribute("href", /^geo:/);
  await detail.getByRole("button", { name: "Edit" }).click();
  const edit = page.getByRole("dialog", { name: "Edit event" });
  await expect(edit.getByLabel("Title")).toHaveValue("Picnic E2E");
  await edit.getByLabel("Title").fill("Picnic E2E (moved)");
  await edit.getByRole("button", { name: "Save" }).click();
  await expect(edit).toBeHidden();
  const renamed = page.getByRole("button", { name: "Picnic E2E (moved)" });
  await expect(renamed).toBeVisible();

  await renamed.click();
  await page
    .getByRole("dialog", { name: "Picnic E2E (moved)" })
    .getByRole("button", { name: "Delete" })
    .click();
  const confirm = page.getByRole("alertdialog", { name: "Delete this event?" });
  await confirm.getByRole("button", { name: "Delete" }).click();
  await expect(confirm).toBeHidden();
  await expect(renamed).toHaveCount(0);
});

test("CAL-4: the delete dialog of a repeating event starts on This event only every time", async ({
  page,
}) => {
  // The calendar keeps one delete dialog for every series, and it remembered the last choice: "All events" chosen for
  // one series was already chosen for the next, so pressing Delete removed the whole of a series nobody chose.
  const day = "2031-04-23";
  const titles = ["Piano Scope E2E", "Soccer Scope E2E"] as const;
  // Leftovers from an earlier failed run would double the locators.
  const range = `start=${day}T00:00:00Z&end=2031-04-26T00:00:00Z`;
  const existing = (await (await page.request.get(`/api/v1/events?${range}`)).json()) as {
    eventId: string;
    title: string;
  }[];
  for (const occurrence of existing) {
    if (occurrence.title.endsWith(" Scope E2E")) {
      await page.request.delete(`/api/v1/events/${occurrence.eventId}`);
    }
  }
  const ids: string[] = [];
  for (const [title, hour] of [
    [titles[0], "10"],
    [titles[1], "15"],
  ] as const) {
    const created = await page.request.post("/api/v1/events", {
      data: {
        title,
        when: {
          allDay: false,
          start: `${day}T${hour}:00:00Z`,
          end: `${day}T${hour}:30:00Z`,
          tzid: "UTC",
        },
        // Two days only, so the series shows in no other test's week.
        rrule: "FREQ=DAILY;COUNT=2",
      },
    });
    expect(created.status(), await created.text()).toBe(201);
    ids.push(((await created.json()) as { id: string }).id);
  }

  await page.goto(`/app/calendar?date=${day}&view=week`);
  await expect(page.getByRole("region", { name: "Calendar" })).toBeVisible();
  const scope = page.getByRole("dialog", { name: "Delete repeating event" });

  const piano = page.getByRole("button", { name: titles[0] });
  await piano.first().click();
  await page
    .getByRole("dialog", { name: titles[0] })
    .getByRole("button", { name: "Delete" })
    .click();
  await expect(scope.getByRole("radio", { name: "This event only", exact: true })).toBeChecked();
  await scope.getByRole("radio", { name: "All events", exact: true }).click();
  await expect(scope.getByRole("radio", { name: "All events", exact: true })).toBeChecked();
  await scope.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(scope).toBeHidden();
  await expect(piano).toHaveCount(0);

  const soccer = page.getByRole("button", { name: titles[1] });
  await soccer.first().click();
  await page
    .getByRole("dialog", { name: titles[1] })
    .getByRole("button", { name: "Delete" })
    .click();
  await expect(scope.getByRole("radio", { name: "This event only", exact: true })).toBeChecked();
  await expect(scope.getByRole("radio", { name: "All events", exact: true })).not.toBeChecked();
  await scope.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(scope).toBeHidden();
  await expect(soccer.first()).toBeVisible();

  for (const id of ids) await page.request.delete(`/api/v1/events/${id}`);
});
