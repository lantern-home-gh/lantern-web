// meals.spec.ts: the Meals week in the app on the runtime image.

// The sidebar opens it on this week with the four default slots, a meal planned through the API shows in its day and
// slot, paging moves by weeks with the day in the address, and a phone shows the week as a list of days. The editor
// adds, moves, and deletes meals on a desktop and a phone; the Plan menu repeats last week, saves and applies a
// template, and opens Manage templates and Meal slots; adding the week to groceries merges milk from two recipes; a
// child sees no edit controls; and a meal added offline on a phone waits, survives a reload, and reaches the server
// once. Each test removes what it adds.

import { expect, test, type APIRequestContext, type Locator, type Page } from "@playwright/test";
import { E2E_BASE_URL } from "./display.ts";
import { E2E_AUTH, householdDay, signInThroughForm } from "./household.ts";
import { startLocalOrigin } from "./local-origin.ts";
import { cacheSaved } from "./offline-cache.ts";

interface WeekEntry {
  id: string;
  slotId: string;
  freeText: string | null;
  recipe: { id: string } | null;
  memberIds: string[];
}

/**
 * This week's meals as the server has them.
 *
 * @param request - A request context signed in as the admin.
 * @returns The entries.
 */
async function weekEntries(request: APIRequestContext): Promise<WeekEntry[]> {
  const week = (await (await request.get(`/api/v1/meal-plan?week=${householdDay()}`)).json()) as {
    entries: WeekEntry[];
  };
  return week.entries;
}

/**
 * A slot's id by its kind.
 *
 * @param request - A request context signed in as the admin.
 * @param kind - The slot's kind.
 * @returns Its id.
 */
async function slotId(request: APIRequestContext, kind: string): Promise<string> {
  const slots = (await (await request.get("/api/v1/meal-slots")).json()) as {
    id: string;
    kind: string;
  }[];
  const slot = slots.find((entry) => entry.kind === kind);
  if (slot === undefined) throw new Error(`Setup makes a ${kind} slot.`);
  return slot.id;
}

/**
 * Removes this week's meals with the given texts or recipes, and the recipes.
 *
 * @param request - A request context signed in as the admin.
 * @param texts - Free texts to remove.
 * @param recipeIds - Recipes whose meals, and themselves, to remove.
 */
async function cleanUp(
  request: APIRequestContext,
  texts: string[],
  recipeIds: string[] = [],
): Promise<void> {
  for (const entry of await weekEntries(request)) {
    if (texts.includes(entry.freeText ?? "") || recipeIds.includes(entry.recipe?.id ?? "")) {
      await request.delete(`/api/v1/meal-entries/${entry.id}`);
    }
  }
  for (const id of recipeIds) await request.delete(`/api/v1/recipes/${id}`);
}

/**
 * Plans a free-text meal.
 *
 * @param request - A request context signed in as the admin.
 * @param date - Its day.
 * @param kind - Its slot's kind.
 * @param freeText - What it is.
 * @returns The entry's id.
 */
async function plan(
  request: APIRequestContext,
  date: string,
  kind: string,
  freeText: string,
): Promise<string> {
  const slots = (await (await request.get("/api/v1/meal-slots")).json()) as {
    id: string;
    kind: string;
  }[];
  const slot = slots.find((entry) => entry.kind === kind);
  const created = await request.post("/api/v1/meal-entries", {
    data: { date, slotId: slot?.id, freeText },
  });
  expect(created.status(), await created.text()).toBe(201);
  return ((await created.json()) as { id: string }).id;
}

test.describe("the Meals week on a desktop", () => {
  test.use({ storageState: E2E_AUTH.admin, viewport: { width: 1440, height: 900 } });

  test("MEAL-1: the week shows Breakfast, Lunch, Dinner, and Snack", async ({ page }) => {
    const id = await plan(page.request, householdDay(), "dinner", "Planned E2E");
    try {
      await page.goto("/app");
      await page
        .getByRole("navigation", { name: "Sections" })
        .getByRole("link", { name: "Meals" })
        .click();
      await expect(page).toHaveURL(/\/app\/meals$/);
      const week = page.getByRole("table", { name: /^Meals,/ });
      for (const slot of ["Breakfast", "Lunch", "Dinner", "Snack"]) {
        await expect(week.getByRole("rowheader", { name: slot })).toBeVisible();
      }
      // Today's column is marked, and tonight's dinner sits in its cell.
      await expect(week.locator('[aria-current="date"]')).toBeVisible();
      const dinner = week.getByRole("row", { name: /Dinner/ });
      await expect(dinner.getByText("Planned E2E")).toBeVisible();

      // A week on, the address names the next week's first day; This week takes the day out again.
      await page.getByRole("button", { name: "Next week" }).click();
      await expect(page).toHaveURL(/\/app\/meals\?date=\d{4}-\d{2}-\d{2}$/);
      await expect(dinner.getByText("Planned E2E")).toHaveCount(0);
      await page.getByRole("button", { name: "This week" }).click();
      await expect(page).toHaveURL(/\/app\/meals$/);
      await expect(dinner.getByText("Planned E2E")).toBeVisible();
    } finally {
      await page.request.delete(`/api/v1/meal-entries/${id}`);
    }
  });
});

test.describe("the Meals week on a phone", () => {
  test.use({
    storageState: E2E_AUTH.admin,
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });

  test("MEAL-1: a phone shows the week as a list of days", async ({ page }) => {
    const id = await plan(page.request, householdDay(), "breakfast", "Porridge E2E");
    try {
      await page.goto("/app/meals");
      const today = page.getByRole("heading", { level: 2 }).filter({ hasText: /^Today/ });
      await expect(today).toHaveAttribute("aria-current", "date");
      await expect(page.getByText("Porridge E2E")).toBeVisible();
      await expect(page.getByRole("table")).toHaveCount(0);
    } finally {
      await page.request.delete(`/api/v1/meal-entries/${id}`);
    }
  });
});

/**
 * Chooses an option in an `OrderedSelectField` (the meal editor's Day and Mealtime, #1666): a combobox whose list the
 * page draws in a popup outside the dialog, so the option is found on the page.
 *
 * @param page - The page the field is on.
 * @param field - The field's combobox.
 * @param label - The option's label.
 */
async function chooseOption(page: Page, field: Locator, label: string): Promise<void> {
  await field.click();
  await page.getByRole("option", { name: label, exact: true }).click();
  await expect(field).toContainText(label);
}

/**
 * Adds a free-text meal and a recipe meal for two people through the editor, moves the first, and deletes the second,
 * checking the server after each step.
 *
 * @param page - A page signed in as the admin, on the desktop or a phone.
 * @param tag - Tells this run's meals from the other layout's.
 */
async function addMoveDelete(page: Page, tag: string): Promise<void> {
  const soup = `Lentil soup ${tag}`;
  const pizza = `Pizza night ${tag}`;
  const created = await page.request.post("/api/v1/recipes", {
    data: {
      title: soup,
      sourceUrl: `https://recipes.example.com/lentil-soup-${tag.toLowerCase()}`,
    },
  });
  expect(created.status(), await created.text()).toBe(201);
  const recipeId = ((await created.json()) as { id: string }).id;
  try {
    await page.goto("/app/meals");
    await expect(page.getByRole("button", { name: "Add meal" })).toBeVisible();

    // Free text, from a preset and then made this run's own, into lunch.
    await page.getByRole("button", { name: "Add meal" }).click();
    let dialog = page.getByRole("dialog", { name: "Add a meal" });
    await dialog.getByRole("button", { name: "Free text" }).click();
    await dialog.getByRole("button", { name: "Pizza night" }).click();
    await expect(dialog.getByLabel("What it is")).toHaveValue("Pizza night");
    await dialog.getByLabel("What it is").fill(pizza);
    await chooseOption(page, dialog.getByRole("combobox", { name: "Mealtime" }), "Lunch");
    await dialog.getByRole("button", { name: "Add", exact: true }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByRole("button", { name: new RegExp(pizza) })).toBeVisible();

    // A recipe from the box, for Sam and Kit, into dinner (Add meal's default).
    await page.getByRole("button", { name: "Add meal" }).click();
    dialog = page.getByRole("dialog", { name: "Add a meal" });
    await dialog.getByLabel("Find a recipe").fill(soup);
    await dialog.getByRole("radio", { name: soup }).click();
    const who = dialog.getByRole("group", { name: "Who it's for" });
    await who.getByRole("button", { name: "Sam" }).click();
    await who.getByRole("button", { name: "Kit" }).click();
    await dialog.getByRole("button", { name: "Add", exact: true }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByRole("button", { name: new RegExp(soup) })).toBeVisible();
    const dinner = await slotId(page.request, "dinner");
    await expect
      .poll(async () => {
        const meal = (await weekEntries(page.request)).find((e) => e.recipe?.id === recipeId);
        return meal === undefined
          ? null
          : `${String(meal.slotId === dinner)}:${String(meal.memberIds.length)}`;
      })
      .toBe("true:2");

    // The free-text meal moves to snack: a slot change alone.
    await page.getByRole("button", { name: new RegExp(pizza) }).click();
    dialog = page.getByRole("dialog", { name: "Edit meal" });
    await chooseOption(page, dialog.getByRole("combobox", { name: "Mealtime" }), "Snack");
    await dialog.getByRole("button", { name: "Save" }).click();
    await expect(dialog).toBeHidden();
    const snack = await slotId(page.request, "snack");
    await expect
      .poll(async () => (await weekEntries(page.request)).find((e) => e.freeText === pizza)?.slotId)
      .toBe(snack);

    // The recipe meal is deleted, after a confirmation.
    await page.getByRole("button", { name: new RegExp(soup) }).click();
    await page
      .getByRole("dialog", { name: "Edit meal" })
      .getByRole("button", { name: "Delete meal" })
      .click();
    await page
      .getByRole("alertdialog", { name: "Delete this meal?" })
      .getByRole("button", { name: "Delete" })
      .click();
    await expect(page.getByRole("button", { name: new RegExp(soup) })).toHaveCount(0);
    await expect
      .poll(async () => (await weekEntries(page.request)).some((e) => e.recipe?.id === recipeId))
      .toBe(false);
  } finally {
    await cleanUp(page.request, [pizza], [recipeId]);
  }
}

test.describe("the meal editor on a desktop", () => {
  test.use({ storageState: E2E_AUTH.admin, viewport: { width: 1440, height: 900 } });

  test("MEAL-2: a free-text meal and a recipe meal with two members are added, one is moved, and one is deleted", async ({
    page,
  }) => {
    await addMoveDelete(page, "Desk E2E");
  });

  test("MEAL-2: an empty cell's + adds a meal on that day and in that slot", async ({ page }) => {
    const text = "Soup and bread E2E";
    try {
      await page.goto("/app/meals");
      await page
        .getByRole("button", { name: /^Add Breakfast on / })
        .first()
        .click();
      const dialog = page.getByRole("dialog", { name: "Add a meal" });
      await dialog.getByRole("button", { name: "Free text" }).click();
      await dialog.getByLabel("What it is").fill(text);
      await dialog.getByRole("button", { name: "Add", exact: true }).click();
      await expect(
        page
          .getByRole("row", { name: /Breakfast/ })
          .getByRole("button", { name: new RegExp(text) }),
      ).toBeVisible();
    } finally {
      await cleanUp(page.request, [text]);
    }
  });
});

test.describe("the meal editor on a phone", () => {
  test.use({
    storageState: E2E_AUTH.admin,
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });

  test("MEAL-2: a free-text meal and a recipe meal with two members are added, one is moved, and one is deleted", async ({
    page,
  }) => {
    await addMoveDelete(page, "Phone E2E");
  });
});

/**
 * The meals of the week holding a day, as the server has them.
 *
 * @param request - A request context signed in as the admin.
 * @param day - Any day of the week.
 * @returns Its entries.
 */
async function entriesOf(request: APIRequestContext, day: string): Promise<WeekEntry[]> {
  const week = (await (await request.get(`/api/v1/meal-plan?week=${day}`)).json()) as {
    entries: WeekEntry[];
  };
  return week.entries;
}

/**
 * Removes the meals with a text from the weeks holding some days.
 *
 * @param request - A request context signed in as the admin.
 * @param days - A day of each week.
 * @param text - The meals' free text.
 */
async function removeMeals(
  request: APIRequestContext,
  days: string[],
  text: string,
): Promise<void> {
  for (const day of days) {
    for (const entry of await entriesOf(request, day)) {
      if (entry.freeText === text) await request.delete(`/api/v1/meal-entries/${entry.id}`);
    }
  }
}

// Weeks in 2033, which no other test plans in, so a copy finds only what the test put there.
test.describe("the Plan menu", () => {
  test.use({ storageState: E2E_AUTH.admin, viewport: { width: 1440, height: 900 } });

  test("MEAL-8: repeat last week copies its meals, and a second press adds nothing", async ({
    page,
  }) => {
    // Seven days before the week on screen's Wednesday: last week, whatever day the household's weeks start.
    await plan(page.request, "2033-03-02", "dinner", "Repeated E2E");
    try {
      await page.goto("/app/meals?date=2033-03-09");
      await page.getByRole("button", { name: "Plan", exact: true }).click();
      await page.getByRole("menuitem", { name: "Repeat last week" }).click();
      await expect(page.getByText("Added 1 meal from last week.")).toBeVisible();
      const week = page.getByRole("table", { name: /^Meals,/ });
      await expect(week.getByText("Repeated E2E")).toBeVisible();

      // The meal is there now, so pressing again adds nothing.
      await page.getByRole("button", { name: "Plan", exact: true }).click();
      await page.getByRole("menuitem", { name: "Repeat last week" }).click();
      await expect(
        page.getByText("Nothing new from last week. 1 was already here or has gone."),
      ).toBeVisible();
      expect(
        (await entriesOf(page.request, "2033-03-09")).filter(
          (entry) => entry.freeText === "Repeated E2E",
        ),
      ).toHaveLength(1);
    } finally {
      await removeMeals(page.request, ["2033-03-02", "2033-03-09"], "Repeated E2E");
    }
  });

  test("MEAL-8: a saved template applies to next week", async ({ page }) => {
    await plan(page.request, "2033-04-06", "lunch", "Template E2E");
    try {
      await page.goto("/app/meals?date=2033-04-06");
      await page.getByRole("button", { name: "Plan", exact: true }).click();
      await page.getByRole("menuitem", { name: "Save week as template" }).click();
      const dialog = page.getByRole("dialog", { name: "Save this week as a template" });
      await dialog.getByLabel("Name").fill("Usual week E2E");
      await dialog.getByRole("button", { name: "Save template" }).click();
      await expect(page.getByText("Saved Usual week E2E.")).toBeVisible();

      await page.getByRole("button", { name: "Next week" }).click();
      await page.getByRole("button", { name: "Plan", exact: true }).click();
      await page.getByRole("menuitem", { name: "Apply a template" }).click();
      await page.getByRole("menuitem", { name: "Usual week E2E" }).click();
      await expect(page.getByText("Usual week E2E: added 1 meal.")).toBeVisible();
      await expect(
        page.getByRole("table", { name: /^Meals,/ }).getByText("Template E2E"),
      ).toBeVisible();
    } finally {
      await removeMeals(page.request, ["2033-04-06", "2033-04-13"], "Template E2E");
      const templates = (await (await page.request.get("/api/v1/meal-templates")).json()) as {
        id: string;
        name: string;
      }[];
      for (const template of templates.filter((entry) => entry.name === "Usual week E2E")) {
        await page.request.delete(`/api/v1/meal-templates/${template.id}`);
      }
    }
  });

  test("MEAL-8: a template is renamed and deleted from Manage templates, reached from the Plan menu", async ({
    page,
  }) => {
    const created = await page.request.post("/api/v1/meal-templates", {
      data: { name: "Rename me E2E", fromWeek: "2033-05-04" },
    });
    expect(created.status(), await created.text()).toBe(201);
    const { id } = (await created.json()) as { id: string };
    try {
      await page.goto("/app/meals");
      await page.getByRole("button", { name: "Plan", exact: true }).click();
      await page.getByRole("menuitem", { name: "Manage templates" }).click();
      await expect(page).toHaveURL(/\/app\/meals\/templates$/);

      await page.getByRole("button", { name: "Rename Rename me E2E" }).click();
      const dialog = page.getByRole("dialog", { name: "Rename template" });
      await dialog.getByLabel("Name").fill("Renamed E2E");
      await dialog.getByRole("button", { name: "Save name" }).click();
      await expect(
        page.getByRole("list", { name: "Template weeks" }).getByText("Renamed E2E"),
      ).toBeVisible();

      await page.getByRole("button", { name: "Delete Renamed E2E" }).click();
      await page
        .getByRole("alertdialog", { name: "Delete this template?" })
        .getByRole("button", { name: "Delete" })
        .click();
      await expect(page.getByText("Renamed E2E")).toHaveCount(0);
    } finally {
      await page.request.delete(`/api/v1/meal-templates/${id}`);
    }
  });

  // The slots are the household's, so the test puts Snack and Lunch back as they were.
  test("MEAL-1: an adult opens Meal slots from the Plan menu, hides Snack, and the week no longer shows it; a renamed slot shows its new name", async ({
    page,
  }) => {
    const snack = await slotId(page.request, "snack");
    const lunch = await slotId(page.request, "lunch");
    try {
      await page.goto("/app/meals");
      await page.getByRole("button", { name: "Plan", exact: true }).click();
      await page.getByRole("menuitem", { name: "Meal slots" }).click();
      await expect(page).toHaveURL(/\/app\/meals\/slots$/);

      const shown = page.getByRole("switch", { name: "Snack shown in the week" });
      await shown.click();
      await expect(shown).not.toBeChecked();
      const name = page.getByRole("group", { name: "Lunch" }).getByLabel("Name");
      await name.fill("Midday E2E");
      await name.press("Enter");
      await expect(page.getByRole("group", { name: "Midday E2E" })).toBeVisible();

      await page.getByRole("button", { name: "Week", exact: true }).click();
      const week = page.getByRole("table", { name: /^Meals,/ });
      await expect(week.getByRole("rowheader", { name: "Midday E2E" })).toBeVisible();
      await expect(week.getByRole("rowheader", { name: "Snack" })).toHaveCount(0);
    } finally {
      await page.request.patch(`/api/v1/meal-slots/${snack}`, { data: { visible: true } });
      await page.request.patch(`/api/v1/meal-slots/${lunch}`, { data: { name: null } });
    }
  });
});

/**
 * Adds a recipe and plans it for a day, through the API.
 *
 * @param request - A request context signed in as the admin.
 * @param title - The recipe's title.
 * @param lines - Its ingredient lines.
 * @param date - The day to plan it, as dinner.
 * @returns The recipe's and the meal's ids.
 */
async function planRecipe(
  request: APIRequestContext,
  title: string,
  lines: string[],
  date: string,
): Promise<{ recipeId: string; entryId: string }> {
  const created = await request.post("/api/v1/recipes", {
    data: { title, ingredientLines: lines },
  });
  expect(created.status(), await created.text()).toBe(201);
  const recipeId = ((await created.json()) as { id: string }).id;
  const planned = await request.post("/api/v1/meal-entries", {
    data: { date, slotId: await slotId(request, "dinner"), recipeId },
  });
  expect(planned.status(), await planned.text()).toBe(201);
  return { recipeId, entryId: ((await planned.json()) as { id: string }).id };
}

test.describe("adding meals to groceries", () => {
  test.use({ storageState: E2E_AUTH.admin, viewport: { width: 1440, height: 900 } });

  // A week in 2033 no other test plans in, and almond milk, which nothing else puts on the list.
  test("MEAL-4: adding the week merges milk from two recipes into one grocery item that names both", async ({
    page,
  }) => {
    const pancakes = await planRecipe(
      page.request,
      "Almond pancakes E2E",
      ["300 ml almond milk", "2 eggs"],
      "2033-06-08",
    );
    const porridge = await planRecipe(
      page.request,
      "Almond porridge E2E",
      ["200 ml almond milk"],
      "2033-06-09",
    );
    try {
      await page.goto("/app/meals?date=2033-06-08");
      await page.getByRole("button", { name: "Add week to groceries" }).click();
      const dialog = page.getByRole("dialog", { name: "Add this week to groceries" });
      await expect(dialog.getByRole("checkbox", { name: "300 ml almond milk" })).toBeChecked();
      await dialog.getByRole("button", { name: "Add to list" }).click();
      await expect(dialog).toBeHidden();

      const board = (await (await page.request.get("/api/v1/lists")).json()) as {
        id: string;
        isDefaultGrocery: boolean;
        items: { text: string; recipeIds: string[] }[];
      }[];
      const grocery = board.find((list) => list.isDefaultGrocery);
      const milk = (grocery?.items ?? []).filter((item) => item.text === "almond milk");
      expect(milk).toHaveLength(1);
      expect([...(milk[0]?.recipeIds ?? [])].sort()).toEqual(
        [pancakes.recipeId, porridge.recipeId].sort(),
      );
      await page.goto(`/app/lists/${grocery?.id ?? ""}`);
      await expect(page.getByText(/^from Almond (pancakes|porridge) E2E \+1$/)).toBeVisible();
    } finally {
      const board = (await (await page.request.get("/api/v1/lists")).json()) as {
        id: string;
        items: { id: string; text: string }[];
      }[];
      for (const list of board) {
        for (const item of list.items.filter((entry) =>
          ["almond milk", "eggs"].includes(entry.text),
        )) {
          await page.request.delete(`/api/v1/lists/${list.id}/items/${item.id}`);
        }
      }
      for (const meal of [pancakes, porridge]) {
        await page.request.delete(`/api/v1/meal-entries/${meal.entryId}`);
        await page.request.delete(`/api/v1/recipes/${meal.recipeId}`);
      }
    }
  });
});

// MEM-1: planning meals and changing recipes are `activities.write`, which a child doesn't have.
test("MEAL-2, MEAL-3: a child sees the week and the recipes with no edit controls", async ({
  page,
  browser,
}) => {
  const admin = await browser.newContext({ baseURL: E2E_BASE_URL, storageState: E2E_AUTH.admin });
  const kit = { email: "kit-meals@example.com", password: "kit-meals-e2e-password" };
  const members = (await (await admin.request.get("/api/v1/members")).json()) as {
    id: string;
    name: string;
  }[];
  const kitId = members.find((member) => member.name === "Kit")?.id ?? "";
  const meal = await admin.request.post("/api/v1/meal-entries", {
    data: {
      date: householdDay(),
      slotId: await slotId(admin.request, "lunch"),
      freeText: "Child view E2E",
    },
  });
  expect(meal.status(), await meal.text()).toBe(201);
  const recipe = await admin.request.post("/api/v1/recipes", {
    data: { title: "Child recipe E2E" },
  });
  expect(recipe.status(), await recipe.text()).toBe(201);
  const recipeId = ((await recipe.json()) as { id: string }).id;
  const given = await admin.request.put(`/api/v1/members/${kitId}/login`, { data: kit });
  expect(given.status(), await given.text()).toBe(200);
  try {
    await page.goto("/login");
    // Better Auth allows three sign-ins per ten seconds for the whole stack; the window is waited out if it's used up.
    await signInThroughForm(page, kit);
    await page.goto("/app/meals");
    await expect(page.getByText("Child view E2E")).toBeVisible();
    await expect(page.getByRole("button", { name: "Add meal" })).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: /^Add (Breakfast|Lunch|Dinner|Snack) on / }),
    ).toHaveCount(0);
    await expect(page.getByRole("button", { name: /Child view E2E/ })).toHaveCount(0);

    // The recipe box and a recipe, with neither Add recipe nor Edit; the editor's address goes back to the box.
    await page.goto("/app/meals/recipes");
    await expect(page.getByRole("link", { name: "Child recipe E2E" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Add recipe" })).toHaveCount(0);
    await page.goto(`/app/meals/recipes/${recipeId}`);
    await expect(page.getByRole("heading", { name: "Child recipe E2E" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Edit", exact: true })).toHaveCount(0);
    await page.goto(`/app/meals/recipes/${recipeId}/edit`);
    await expect(page).toHaveURL(/\/app\/meals\/recipes$/);
  } finally {
    await admin.request.delete(`/api/v1/recipes/${recipeId}`);
    await admin.request.delete(`/api/v1/members/${kitId}/login`);
    await cleanUp(admin.request, ["Child view E2E"]);
    await admin.close();
  }
});

test("APP-3: a meal added offline on a phone is marked waiting, survives a reload, and is saved once on reconnect", async ({
  browser,
  baseURL,
}) => {
  test.skip(
    process.env.PLAYWRIGHT_WS_ENDPOINT === undefined,
    "Needs the remote browser, whose localhost reaches this process.",
  );
  // The reconnect after the server comes back can wait out the stream's backoff, up to a minute.
  test.setTimeout(180_000);
  const stew = "Camp stew E2E";
  const origin = await startLocalOrigin(baseURL ?? "");
  const admin = await browser.newContext({ baseURL: E2E_BASE_URL, storageState: E2E_AUTH.admin });
  const seeded = await plan(admin.request, householdDay(), "breakfast", "Toast offline E2E");
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });
  try {
    await context.addCookies(
      (await admin.cookies()).map((cookie) => ({ ...cookie, domain: "localhost", secure: false })),
    );
    const page = await context.newPage();
    await page.goto(`${origin.url}/app/meals`);
    await expect(page.getByText("Toast offline E2E")).toBeVisible();
    await page.evaluate("navigator.serviceWorker.ready.then(() => true)");
    await expect.poll(() => cacheSaved(page, "Toast offline E2E")).toBe(true);

    // The signal goes; the phone notices, and a meal is planned anyway.
    origin.setReachable(false);
    const offline = page.getByRole("status").filter({ hasText: /^Offline/ });
    await expect(offline).toBeVisible({ timeout: 15_000 });
    await page.getByRole("button", { name: "Add meal" }).click();
    const dialog = page.getByRole("dialog", { name: "Add a meal" });
    await dialog.getByRole("button", { name: "Free text" }).click();
    await dialog.getByLabel("What it is").fill(stew);
    await dialog.getByRole("button", { name: "Add", exact: true }).click();
    await expect(dialog).toBeHidden();
    const waiting = page.locator("[data-pending]").filter({ hasText: stew });
    await expect(waiting).toBeVisible();

    // A reload with the server still gone: the meal and its queued write come back from IndexedDB, once saved.
    await expect.poll(() => cacheSaved(page, stew)).toBe(true);
    await page.reload();
    await expect(waiting).toBeVisible({ timeout: 30_000 });
    await expect(offline).toBeVisible({ timeout: 15_000 });
    expect((await weekEntries(admin.request)).some((entry) => entry.freeText === stew)).toBe(false);

    // Back in touch, the meal lands once.
    origin.setReachable(true);
    await expect(offline).toHaveCount(0, { timeout: 90_000 });
    await expect
      .poll(
        async () => (await weekEntries(admin.request)).filter((e) => e.freeText === stew).length,
        {
          timeout: 5000,
        },
      )
      .toBe(1);
    await expect(waiting).toHaveCount(0);
  } finally {
    await admin.request.delete(`/api/v1/meal-entries/${seeded}`);
    await cleanUp(admin.request, [stew]);
    await context.close();
    await admin.close();
    await origin.stop();
  }
});
