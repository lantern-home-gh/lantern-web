// recipes.spec.ts: the recipe box and a recipe in the app on the runtime image.

// Search finds a recipe by an ingredient, the star makes it a favourite and the Favourites chip keeps it, a recipe's
// servings stepper scales its ingredients (twice the servings, twice the flour) with the servings in the address, Made
// it with a note shows in the log and in last made until it is removed, the rating is set, changed, and cleared, notes
// are edited in place, Not made lately keeps the recipes not made in a month, Delete removes a recipe after a
// confirmation, and no image on either page comes from another origin; and a recipe is typed in by hand, with a
// section, and edited. Each test removes what it adds.

import { expect, test, type APIRequestContext } from "@playwright/test";
import { E2E_AUTH } from "./household.ts";

/**
 * Adds a recipe through the API.
 *
 * @param request - A request context signed in as the admin.
 * @param title - Its title.
 * @param fields - The rest of the body.
 * @returns Its id.
 */
async function makeRecipe(
  request: APIRequestContext,
  title: string,
  fields: Record<string, unknown> = {},
): Promise<string> {
  const created = await request.post("/api/v1/recipes", { data: { title, ...fields } });
  expect(created.status(), await created.text()).toBe(201);
  return ((await created.json()) as { id: string }).id;
}

/**
 * Whether a recipe is a favourite, as the server has it.
 *
 * @param request - A request context signed in as the admin.
 * @param id - The recipe.
 * @returns The favourite flag.
 */
async function isFavorite(request: APIRequestContext, id: string): Promise<boolean> {
  return ((await (await request.get(`/api/v1/recipes/${id}`)).json()) as { favorite: boolean })
    .favorite;
}

test.describe("the recipe box", () => {
  test.use({ storageState: E2E_AUTH.admin, viewport: { width: 1440, height: 900 } });

  test("MEAL-3: search, favourite, and scale a recipe", async ({ page }) => {
    const pancakes = await makeRecipe(page.request, "Pancakes E2E", {
      sourceUrl: "https://recipes.example.com/pancakes-e2e",
      servings: 4,
      ingredientLines: ["200 g plain flour", "2 eggs", "300 ml milk"],
      steps: [{ text: "Whisk everything together." }, { text: "Fry in a hot pan." }],
      tags: ["breakfast"],
    });
    const soup = await makeRecipe(page.request, "Tomato soup E2E", {
      ingredientLines: ["6 tomatoes"],
    });
    try {
      await page.goto("/app/meals");
      await page
        .getByRole("group", { name: "Meals view" })
        .getByRole("button", { name: "Recipes" })
        .click();
      await expect(page).toHaveURL(/\/app\/meals\/recipes$/);

      // An ingredient finds its recipe, and the address keeps the search.
      await page.getByRole("searchbox", { name: "Search recipes or ingredients" }).fill("flour");
      await expect(page).toHaveURL(/\/app\/meals\/recipes\?q=flour$/);
      await expect(page.getByRole("link", { name: "Pancakes E2E" })).toBeVisible();
      await expect(page.getByRole("link", { name: "Tomato soup E2E" })).toHaveCount(0);

      // The star makes it a favourite; the Favourites chip keeps it in view.
      const star = page.getByRole("button", { name: "Favourite: Pancakes E2E" });
      await expect(star).toHaveAttribute("aria-pressed", "false");
      await star.click();
      await expect(star).toHaveAttribute("aria-pressed", "true");
      await expect.poll(() => isFavorite(page.request, pancakes)).toBe(true);
      await page
        .getByRole("group", { name: "Filters" })
        .getByRole("button", { name: "Favourites" })
        .click();
      await expect(page).toHaveURL(/favorites=1/);
      await expect(page.getByRole("link", { name: "Pancakes E2E" })).toBeVisible();

      // The recipe for twice the servings needs twice the flour.
      await page.getByRole("link", { name: "Pancakes E2E" }).click();
      await expect(page).toHaveURL(new RegExp(`/app/meals/recipes/${pancakes}$`));
      const flour = page.getByRole("listitem").filter({ hasText: "plain flour" });
      await expect(flour).toContainText("200 g");
      for (let step = 0; step < 4; step += 1) {
        await page.getByRole("button", { name: "More servings" }).click();
      }
      await expect(page.getByRole("group", { name: "Servings" })).toContainText("Serves 8");
      await expect(flour).toContainText("400 g");
      await expect(page).toHaveURL(/\?servings=8$/);
      await expect(page.getByRole("link", { name: "From recipes.example.com" })).toHaveAttribute(
        "href",
        "https://recipes.example.com/pancakes-e2e",
      );
    } finally {
      await page.request.delete(`/api/v1/recipes/${pancakes}`);
      await page.request.delete(`/api/v1/recipes/${soup}`);
    }
  });

  test("MEAL-3: Made it with a note shows in the log and in last made, until it is removed", async ({
    page,
  }) => {
    const id = await makeRecipe(page.request, "Shakshuka E2E", { ingredientLines: ["4 eggs"] });
    try {
      await page.goto(`/app/meals/recipes/${id}`);
      await expect(page.getByText("Not made yet")).toBeVisible();
      await page.getByRole("button", { name: "Made it" }).click();
      const dialog = page.getByRole("dialog", { name: "Made it" });
      await dialog.getByLabel("Note").fill("Kids loved it");
      await dialog.getByRole("button", { name: "Save" }).click();
      await expect(dialog).toBeHidden();
      await expect(page.getByText("Last made today · Made once")).toBeVisible();
      const log = page.getByRole("list", { name: "History" });
      await expect(log.getByRole("listitem")).toHaveCount(1);
      await expect(log).toContainText("Kids loved it");

      // Removing it, after a confirmation, leaves the recipe never made.
      await log.getByRole("button", { name: /^Remove / }).click();
      await page
        .getByRole("alertdialog", { name: "Remove this entry?" })
        .getByRole("button", { name: "Remove" })
        .click();
      await expect(page.getByText("Not made yet")).toBeVisible();
      await expect(log).toHaveCount(0);
    } finally {
      await page.request.delete(`/api/v1/recipes/${id}`);
    }
  });

  test("MEAL-3: the rating is set, changed, and cleared, and notes are edited in place", async ({
    page,
  }) => {
    const id = await makeRecipe(page.request, "Risotto E2E", { ingredientLines: ["300 g rice"] });
    // The signed-in member's own rating (#1804), read from `ratingSummary`: `rating` is the rounded average again, as
    // older phone apps parse it (#1844).
    const saved = async () =>
      (await (await page.request.get(`/api/v1/recipes/${id}`)).json()) as {
        rating: number | null;
        ratingSummary: { average: number | null; count: number; mine: number | null };
        notes: string | null;
      };
    try {
      await page.goto(`/app/meals/recipes/${id}`);
      await expect(page.getByText("Not rated yet")).toBeVisible();
      const stars = page.getByRole("group", { name: "Your rating" });
      await stars.getByRole("button", { name: "4 stars" }).click();
      await expect(stars.getByRole("button", { name: "4 stars" })).toHaveAttribute(
        "aria-pressed",
        "true",
      );
      await expect.poll(async () => (await saved()).ratingSummary.mine).toBe(4);
      await expect(page.getByText("4 from 1")).toBeVisible();
      await stars.getByRole("button", { name: "2 stars" }).click();
      await expect.poll(async () => (await saved()).ratingSummary.mine).toBe(2);
      // Pressing the current star again clears the rating, so the page must show 2 as the rating first: it reads the
      // saved rating back a moment after the server has it.
      await expect(stars.getByRole("button", { name: "2 stars" })).toHaveAttribute(
        "aria-pressed",
        "true",
      );
      await stars.getByRole("button", { name: "2 stars" }).click();
      await expect.poll(async () => (await saved()).ratingSummary.mine).toBeNull();
      await expect(page.getByText("Not rated yet")).toBeVisible();

      await page.getByRole("button", { name: "Add notes" }).click();
      await page.getByLabel("Notes").fill("Stir in the parmesan off the heat.");
      await page.getByRole("button", { name: "Save notes" }).click();
      await expect(page.getByText("Stir in the parmesan off the heat.")).toBeVisible();
      await page.getByRole("button", { name: "Edit notes" }).click();
      await page.getByLabel("Notes").fill("Parmesan and butter, off the heat.");
      await page.getByRole("button", { name: "Save notes" }).click();
      await expect(page.getByText("Parmesan and butter, off the heat.")).toBeVisible();
      await expect
        .poll(async () => (await saved()).notes)
        .toBe("Parmesan and butter, off the heat.");
    } finally {
      await page.request.delete(`/api/v1/recipes/${id}`);
    }
  });

  test("MEAL-3: Not made lately keeps recipes made over a month ago or never, not one made yesterday", async ({
    page,
  }) => {
    // Days in UTC; the household's day may differ by one, which 1 and 40 days leave on the same side of 30.
    const daysAgo = (days: number) =>
      new Date(Date.now() - days * 24 * 3600 * 1000).toISOString().slice(0, 10);
    const ids: string[] = [];
    try {
      for (const [title, days] of [
        ["Forgotten stew E2E", 40],
        ["Fresh salad E2E", 1],
        ["Untried tart E2E", null],
      ] as const) {
        const id = await makeRecipe(page.request, title, { ingredientLines: ["1 onion"] });
        ids.push(id);
        if (days !== null) {
          const made = await page.request.post(`/api/v1/recipes/${id}/cooks`, {
            data: { date: daysAgo(days) },
          });
          expect(made.status(), await made.text()).toBe(201);
        }
      }
      await page.goto("/app/meals/recipes?q=E2E");
      await expect(page.getByRole("link", { name: "Fresh salad E2E" })).toBeVisible();
      await page
        .getByRole("group", { name: "Filters" })
        .getByRole("button", { name: "Not made lately" })
        .click();
      await expect(page).toHaveURL(/notMadeLately=1/);
      await expect(page.getByRole("link", { name: "Forgotten stew E2E" })).toBeVisible();
      await expect(page.getByRole("link", { name: "Untried tart E2E" })).toBeVisible();
      await expect(page.getByRole("link", { name: "Fresh salad E2E" })).toHaveCount(0);
      // The cards say when each was last made.
      await expect(page.getByText("Not made yet").first()).toBeVisible();
    } finally {
      for (const id of ids) await page.request.delete(`/api/v1/recipes/${id}`);
    }
  });

  test("MEAL-3: a family recipe typed in by hand, with an ingredient section, shows its parsed lines", async ({
    page,
  }) => {
    let id = "";
    try {
      await page.goto("/app/meals/recipes");
      await page.getByRole("button", { name: "Add recipe" }).click();
      await expect(page).toHaveURL(/\/app\/meals\/recipes\/new$/);
      // Save checks the title first.
      await page.getByRole("button", { name: "Save recipe" }).click();
      await expect(
        page.getByText("Give the recipe a title of up to 200 characters."),
      ).toBeVisible();
      await page.getByLabel("Title", { exact: true }).fill("Grandma's scones E2E");
      await page.getByLabel("Servings", { exact: true }).fill("8");
      await page
        .getByLabel("Ingredients", { exact: true })
        .fill("350 g self-raising flour\n85 g butter\nTo serve:\n4 tbsp jam");
      // The preview reads the lines as the recipe will, the section included.
      const preview = page.getByRole("region", { name: "How they read" });
      await expect(preview.getByRole("listitem").filter({ hasText: "flour" })).toContainText(
        "350 g",
      );
      await expect(preview).toContainText("To serve");
      await page
        .getByLabel("Method", { exact: true })
        .fill("Rub the butter into the flour.\nBake for 12 minutes.");
      await page.getByRole("button", { name: "Save recipe" }).click();
      await expect(page).toHaveURL(/\/app\/meals\/recipes\/[0-9a-f-]{36}$/);
      id = new URL(page.url()).pathname.split("/").at(-1) ?? "";
      await expect(page.getByRole("heading", { name: "Grandma's scones E2E" })).toBeVisible();
      await expect(page.getByRole("group", { name: "Servings" })).toContainText("Serves 8");
      await expect(page.getByRole("listitem").filter({ hasText: "jam" })).toContainText("4 tbsp");
      await expect(page.getByText("To serve").first()).toBeVisible();
    } finally {
      if (id !== "") await page.request.delete(`/api/v1/recipes/${id}`);
    }
  });

  test("MEAL-3: editing a recipe's servings and an ingredient saves them", async ({ page }) => {
    const id = await makeRecipe(page.request, "Flapjacks E2E", {
      servings: 12,
      ingredientLines: ["250 g oats", "125 g butter"],
    });
    try {
      await page.goto(`/app/meals/recipes/${id}`);
      await page.getByRole("button", { name: "Edit", exact: true }).click();
      await expect(page).toHaveURL(new RegExp(`/app/meals/recipes/${id}/edit$`));
      const ingredients = page.getByLabel("Ingredients", { exact: true });
      await expect(ingredients).toHaveValue("250 g oats\n125 g butter");
      await page.getByLabel("Servings", { exact: true }).fill("16");
      await ingredients.fill("300 g oats\n125 g butter");
      await page.getByRole("button", { name: "Save recipe" }).click();
      await expect(page).toHaveURL(new RegExp(`/app/meals/recipes/${id}$`));
      await expect(page.getByRole("group", { name: "Servings" })).toContainText("Serves 16");
      await expect(page.getByRole("listitem").filter({ hasText: "oats" })).toContainText("300 g");
    } finally {
      await page.request.delete(`/api/v1/recipes/${id}`);
    }
  });

  test("MEAL-3: Delete removes a recipe after a confirmation", async ({ page }) => {
    const id = await makeRecipe(page.request, "Leftover rice E2E", { ingredientLines: ["rice"] });
    try {
      await page.goto(`/app/meals/recipes/${id}`);
      await page.getByRole("button", { name: "Delete", exact: true }).click();
      await page
        .getByRole("alertdialog", { name: "Delete this recipe?" })
        .getByRole("button", { name: "Delete" })
        .click();
      await expect(page).toHaveURL(/\/app\/meals\/recipes$/);
      await expect(page.getByRole("link", { name: "Leftover rice E2E" })).toHaveCount(0);
      expect((await page.request.get(`/api/v1/recipes/${id}`)).status()).toBe(404);
    } finally {
      await page.request.delete(`/api/v1/recipes/${id}`);
    }
  });

  // Recipe pictures are Lantern's own copies (#240): the box and a recipe never load an image from elsewhere.
  test("MEAL-3: no image on the recipe box or a recipe comes from another origin", async ({
    page,
    baseURL,
  }) => {
    const id = await makeRecipe(page.request, "Flatbreads E2E", {
      sourceUrl: "https://recipes.example.com/flatbreads",
      ingredientLines: ["250 g strong flour"],
    });
    const images: string[] = [];
    page.on("request", (request) => {
      if (request.resourceType() === "image") images.push(request.url());
    });
    try {
      await page.goto("/app/meals/recipes");
      await expect(page.getByRole("link", { name: "Flatbreads E2E" })).toBeVisible();
      await page.goto(`/app/meals/recipes/${id}`);
      await expect(page.getByRole("heading", { name: "Flatbreads E2E" })).toBeVisible();
      const { origin } = new URL(baseURL ?? "");
      // Every <img>, as the browser resolved it. The e2e project has no DOM types, so this is an expression in a
      // string, which Playwright evaluates as it stands (a function in a string would come back uncalled).
      const shown = await page.evaluate<string[]>(
        "Array.from(document.images, (image) => image.currentSrc || image.src)",
      );
      for (const url of [...images, ...shown]) expect(new URL(url).origin, url).toBe(origin);
    } finally {
      await page.request.delete(`/api/v1/recipes/${id}`);
    }
  });
});
