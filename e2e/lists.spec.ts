// lists.spec.ts: the Lists screen on the runtime image, on a desktop and a phone: quick add, checking, Undo, the list
// editor, item edits, categories, products, stores, reordering, and sharing. Each test makes and removes its data.

// On both devices, the sidebar opens the default Grocery list, an item added through quick add lands under its
// category with its amount read off, and an item is checked, unchecked, cleared, and brought back with Undo. On a
// desktop: a list is made, renamed, and deleted; an item is edited in place, deleted and brought back, and moved to
// another category, which the next item of its name follows; products are recategorized, renamed, and merged on the
// Products page, and given a store there, which an item quick-added then is for; a store is added, renamed, laid out,
// and deleted on the Stores page; a grocery list is shown for a store; items are dragged by mouse and by touch; and a
// shared list's Markdown file matches it.

import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { E2E_AUTH } from "./household.ts";

const DEVICES = [
  { name: "desktop", viewport: { width: 1440, height: 900 }, mobile: false },
  { name: "phone", viewport: { width: 390, height: 844 }, mobile: true },
] as const;

interface BoardList {
  id: string;
  name: string;
  color: string;
  icon: string;
  type: string;
  isDefaultGrocery: boolean;
  items: {
    id: string;
    text: string;
    quantity: number | null;
    unit: string | null;
    category: string | null;
    assigneeIds?: string[];
    checked: boolean;
    storeId?: string | null;
  }[];
}

/**
 * The board as the server has it.
 *
 * @param request - A request context signed in as the admin.
 * @returns Every list with its items.
 */
async function board(request: APIRequestContext): Promise<BoardList[]> {
  const response = await request.get("/api/v1/lists");
  expect(response.status()).toBe(200);
  return (await response.json()) as BoardList[];
}

/**
 * The household's default Grocery list.
 *
 * @param request - A request context signed in as the admin.
 * @returns The list.
 */
async function grocery(request: APIRequestContext): Promise<BoardList> {
  const list = (await board(request)).find((entry) => entry.isDefaultGrocery);
  if (list === undefined) throw new Error("Setup makes a Grocery list.");
  return list;
}

/**
 * Opens the Lists screen from the sidebar, a sheet on the phone.
 *
 * @param page - The app.
 * @param mobile - Whether it is the phone.
 */
async function openLists(page: Page, mobile: boolean): Promise<void> {
  await page.goto("/app");
  if (mobile) await page.getByRole("button", { name: "Toggle the sidebar" }).click();
  await page
    .getByRole("navigation", { name: "Sections" })
    .getByRole("link", { name: "Lists" })
    .click();
  await expect(page).toHaveURL(/\/app\/lists$/);
}

/**
 * Makes a list with items, added in the order given (each new item goes on top).
 *
 * @param page - The page, for its request context.
 * @param name - The list's name.
 * @param texts - The items.
 * @returns The list's id.
 */
async function listWith(page: Page, name: string, texts: string[]): Promise<string> {
  const created = await page.request.post("/api/v1/lists", {
    data: { name, color: "tangerine", icon: "📝", type: "generic" },
  });
  expect(created.status(), await created.text()).toBe(201);
  const { id } = (await created.json()) as { id: string };
  for (const text of texts) {
    const added = await page.request.post(`/api/v1/lists/${id}/items`, { data: { text } });
    expect(added.status(), await added.text()).toBe(201);
  }
  return id;
}

for (const device of DEVICES) {
  test.describe(`the Lists screen on a ${device.name}`, () => {
    test.use({
      storageState: E2E_AUTH.admin,
      viewport: device.viewport,
      isMobile: device.mobile,
      hasTouch: device.mobile,
    });

    test("LST-1: the default Grocery list is there", async ({ page }) => {
      await openLists(page, device.mobile);
      await expect(page.getByRole("region", { name: "Grocery" })).toBeVisible();
      await expect(page.getByLabel("Add an item to Grocery")).toBeVisible();
      const chip = page
        .getByRole("group", { name: "Lists" })
        .getByRole("button", { name: /Grocery/ });
      const { id } = await grocery(page.request);
      if (device.mobile) {
        // A phone shows one list, Grocery unless another is open; its chip opens it by address.
        await expect(chip).toHaveAttribute("aria-pressed", "true");
        await chip.click();
      } else {
        // On the board the first tap scrolls to the list and marks its chip; the second opens it full width.
        await chip.click();
        await expect(chip).toHaveAttribute("aria-pressed", "true");
        await expect(page).toHaveURL(/\/app\/lists$/);
        await chip.click();
      }
      await expect(page).toHaveURL(new RegExp(`/app/lists/${id}$`));
      await expect(page.getByRole("region", { name: "Grocery" })).toBeVisible();
      await page.getByRole("button", { name: "All lists" }).click();
      await expect(page).toHaveURL(/\/app\/lists$/);
    });

    test("LST-2: an item added to the grocery list lands under its aisle", async ({ page }) => {
      // Each device's own item, so the two runs never meet; "milk" files it under Dairy and eggs.
      const text = `E2E ${device.name} milk`;
      try {
        await openLists(page, device.mobile);
        const field = page.getByLabel("Add an item to Grocery");
        if (device.mobile) {
          // A phone has no corner button, only the list's own field, tapped to type in (#1653).
          await expect(page.getByRole("button", { name: "Add an item" })).toHaveCount(0);
          await field.click();
          await expect(field).toBeFocused();
        }
        await field.fill(`2 l ${text}`);
        await field.press("Enter");
        // The field clears at once and keeps the focus for the next item.
        await expect(field).toHaveValue("");
        await expect(field).toBeFocused();
        const column = page.getByRole("region", { name: "Grocery" });
        await expect(
          column
            .getByRole("group", { name: "Dairy and eggs" })
            .getByRole("checkbox", { name: text }),
        ).toBeVisible();
        await expect
          .poll(async () =>
            (await grocery(page.request)).items.filter((item) => item.text === text),
          )
          .toEqual([expect.objectContaining({ quantity: 2, unit: "l", category: "dairy_eggs" })]);
      } finally {
        const list = await grocery(page.request);
        for (const item of list.items.filter((entry) => entry.text === text)) {
          await page.request.delete(`/api/v1/lists/${list.id}/items/${item.id}`);
        }
      }
    });

    test("LST-3: check, uncheck, clear checked, and undo", async ({ page }) => {
      const created = await page.request.post("/api/v1/lists", {
        data: { name: `Jobs E2E ${device.name}`, color: "sky", icon: "🧹", type: "generic" },
      });
      expect(created.status(), await created.text()).toBe(201);
      const list = (await created.json()) as { id: string; name: string };
      try {
        const added = await page.request.post(`/api/v1/lists/${list.id}/items`, {
          data: { text: "Sweep the porch" },
        });
        expect(added.status(), await added.text()).toBe(201);
        // The list open full width, which is also how a phone shows a list other than Grocery.
        await page.goto(`/app/lists/${list.id}`);
        const column = page.getByRole("region", { name: list.name });
        const item = column.getByRole("checkbox", { name: "Sweep the porch" });

        // Checked, it folds into the checked section.
        await item.click();
        const checked = column.getByRole("button", { name: "Checked (1)" });
        await expect(checked).toBeVisible();
        await expect(item).toHaveCount(0);

        // Unchecked from the opened section, it comes back up and the section goes.
        await checked.click();
        await expect(item).toHaveAttribute("aria-checked", "true");
        await item.click();
        await expect(checked).toHaveCount(0);
        await expect(item).toHaveAttribute("aria-checked", "false");

        // Checked and cleared, it goes; Undo brings it back, still checked.
        await item.click();
        await column.getByRole("button", { name: "Clear" }).click();
        await expect(checked).toHaveCount(0);
        await expect(column.getByText("Nothing on this list yet.")).toBeVisible();
        await page.getByRole("button", { name: "Undo" }).click();
        await expect(checked).toBeVisible();
        await expect
          .poll(
            async () => (await board(page.request)).find((entry) => entry.id === list.id)?.items,
          )
          .toEqual([expect.objectContaining({ text: "Sweep the porch", checked: true })]);
      } finally {
        await page.request.delete(`/api/v1/lists/${list.id}`);
      }
    });
  });
}

test.describe("the list editor", () => {
  test.use({ storageState: E2E_AUTH.admin, viewport: { width: 1440, height: 900 } });

  test("LST-1: an adult creates a list with a colour and an icon, renames it, and deletes it", async ({
    page,
  }) => {
    const leftovers = async () =>
      (await board(page.request)).filter((list) => list.name.startsWith("Camping E2E"));
    try {
      await page.goto("/app/lists");
      // The default list can be edited but never deleted.
      await page.getByRole("button", { name: "Grocery: list actions" }).click();
      await expect(page.getByRole("menuitem", { name: "Edit list" })).toBeVisible();
      await expect(page.getByRole("menuitem", { name: "Delete list" })).toHaveCount(0);
      await page.keyboard.press("Escape");

      await page.getByRole("button", { name: "New list" }).click();
      await expect(page).toHaveURL(/\/app\/lists\/new$/);
      const editor = page.getByRole("dialog", { name: "New list" });
      await editor.getByLabel("Name").fill("Camping E2E");
      await editor.getByRole("radio", { name: "Mint" }).click();
      await editor.getByRole("button", { name: "🏕️" }).click();
      // Lists makes an Other list by default, and no to-do lists: they are made in To-dos (LST-8).
      await expect(editor.getByRole("button", { name: "Other" })).toHaveAttribute(
        "aria-pressed",
        "true",
      );
      await expect(editor.getByRole("button", { name: "To-do" })).toHaveCount(0);
      await editor.getByRole("button", { name: "Create list" }).click();
      await expect(editor).toHaveCount(0);
      // Made, the new list opens full width.
      const [made] = await leftovers();
      expect(made).toMatchObject({
        name: "Camping E2E",
        color: "mint",
        icon: "🏕️",
        type: "generic",
      });
      await expect(page).toHaveURL(new RegExp(`/app/lists/${made?.id ?? ""}$`));
      await expect(page.getByRole("region", { name: "Camping E2E" })).toBeVisible();

      await page.getByRole("button", { name: "Camping E2E: list actions" }).click();
      await page.getByRole("menuitem", { name: "Edit list" }).click();
      const edit = page.getByRole("dialog", { name: "Edit Camping E2E" });
      await edit.getByLabel("Name").fill("Camping E2E trip");
      await edit.getByRole("button", { name: "Save" }).click();
      await expect(page.getByRole("region", { name: "Camping E2E trip" })).toBeVisible();

      await page.getByRole("button", { name: "Camping E2E trip: list actions" }).click();
      await page.getByRole("menuitem", { name: "Delete list" }).click();
      await page
        .getByRole("alertdialog", { name: "Delete Camping E2E trip?" })
        .getByRole("button", { name: "Delete list" })
        .click();
      await expect(page).toHaveURL(/\/app\/lists$/);
      await expect(page.getByRole("region", { name: "Camping E2E trip" })).toHaveCount(0);
      await expect.poll(async () => (await leftovers()).length).toBe(0);
    } finally {
      for (const list of await leftovers()) await page.request.delete(`/api/v1/lists/${list.id}`);
    }
  });
});

test.describe("item edits", () => {
  test.use({ storageState: E2E_AUTH.admin, viewport: { width: 1440, height: 900 } });

  test("LST-3: a dialog edits an item's quantity, unit, and assignee", async ({ page }) => {
    const id = await listWith(page, "Baking E2E", ["Flour"]);
    try {
      const members = (await (await page.request.get("/api/v1/members")).json()) as {
        id: string;
        name: string;
      }[];
      const kit = members.find((member) => member.name === "Kit");
      await page.goto(`/app/lists/${id}`);
      const column = page.getByRole("region", { name: "Baking E2E" });
      await column.getByRole("button", { name: "Flour: item actions" }).click();
      await page.getByRole("menuitem", { name: "Edit" }).click();
      const editor = page.getByRole("dialog", { name: "Edit Flour" });
      await expect(editor.getByLabel("Item")).toBeFocused();
      await editor.getByLabel("Amount").fill("1.5");
      await editor.getByLabel("Unit").selectOption("kg");
      await editor.getByRole("button", { name: "Kit" }).click();
      await editor.getByLabel("Amount").press("Enter");
      await expect(editor).toHaveCount(0);
      // The focus is back on the menu that opened it (#1394).
      await expect(column.getByRole("button", { name: "Flour: item actions" })).toBeFocused();
      await expect(column.getByText("1.5 kg")).toBeVisible();
      await expect
        .poll(async () => (await board(page.request)).find((list) => list.id === id)?.items)
        .toEqual([
          expect.objectContaining({
            text: "Flour",
            quantity: 1.5,
            unit: "kg",
            assigneeIds: [kit?.id],
          }),
        ]);

      // Escape leaves the item as it was.
      await column.getByRole("button", { name: "Flour: item actions" }).click();
      await page.getByRole("menuitem", { name: "Edit" }).click();
      await editor.getByLabel("Item").fill("Rye flour");
      await editor.getByLabel("Item").press("Escape");
      await expect(editor).toHaveCount(0);
      await expect(column.getByRole("checkbox", { name: "Flour" })).toBeVisible();
    } finally {
      await page.request.delete(`/api/v1/lists/${id}`);
    }
  });

  test("LST-3: undo after delete brings the item back in place", async ({ page }) => {
    const id = await listWith(page, "Order E2E", ["Sugar", "Butter", "Eggs"]);
    try {
      await page.goto(`/app/lists/${id}`);
      const column = page.getByRole("region", { name: "Order E2E" });
      const order = async () =>
        Promise.all(
          (await column.getByRole("checkbox").all()).map((box) => box.getAttribute("aria-label")),
        );
      await expect.poll(order).toEqual(["Eggs", "Butter", "Sugar"]);
      await column.getByRole("button", { name: "Butter: item actions" }).click();
      await page.getByRole("menuitem", { name: "Delete" }).click();
      await expect.poll(order).toEqual(["Eggs", "Sugar"]);
      await page.getByRole("button", { name: "Undo" }).click();
      await expect.poll(order).toEqual(["Eggs", "Butter", "Sugar"]);
      await expect
        .poll(async () =>
          (await board(page.request))
            .find((list) => list.id === id)
            ?.items.map((item) => item.text),
        )
        .toEqual(["Eggs", "Butter", "Sugar"]);
    } finally {
      await page.request.delete(`/api/v1/lists/${id}`);
    }
  });

  test("LST-2: an adult moves oat milk to Drinks with Always, and the next oat milk lands there", async ({
    page,
  }) => {
    // The starter map files oat milk under Dairy and eggs; a name of its own keeps the category this test sets from
    // reaching any other test's oat milk.
    const text = "E2E oat milk";
    const cleanUp = async () => {
      const list = await grocery(page.request);
      for (const item of list.items.filter((entry) => entry.text === text)) {
        await page.request.delete(`/api/v1/lists/${list.id}/items/${item.id}`);
      }
      // Its product (LST-10), so no other test's oat milk takes its category.
      const products = (await (await page.request.get("/api/v1/products")).json()) as {
        id: string;
        keys: string[];
      }[];
      for (const product of products.filter((entry) => entry.keys.includes("e2e oat milk"))) {
        await page.request.delete(`/api/v1/products/${product.id}`);
      }
    };
    try {
      await page.goto("/app/lists");
      const column = page.getByRole("region", { name: "Grocery" });
      const field = page.getByLabel("Add an item to Grocery");
      await field.fill(text);
      await field.press("Enter");
      await expect(
        column.getByRole("group", { name: "Dairy and eggs" }).getByRole("checkbox", { name: text }),
      ).toBeVisible();

      await column.getByRole("button", { name: `${text}: item actions` }).click();
      await page.getByRole("menuitem", { name: "Move to category…" }).click();
      const dialog = page.getByRole("dialog", { name: `Move ${text}` });
      await expect(
        dialog.getByText(`Every ${text}, on every list, and the next one added go here.`),
      ).toBeVisible();
      await dialog.getByRole("button", { name: "Drinks" }).click();
      await expect(dialog).toHaveCount(0);
      await expect(
        column.getByRole("group", { name: "Drinks" }).getByRole("checkbox", { name: text }),
      ).toBeVisible();

      // The next one, added after the first is gone, goes straight to Drinks.
      const list = await grocery(page.request);
      for (const item of list.items.filter((entry) => entry.text === text)) {
        await page.request.delete(`/api/v1/lists/${list.id}/items/${item.id}`);
      }
      await expect(column.getByRole("checkbox", { name: text })).toHaveCount(0);
      await field.fill(text);
      await field.press("Enter");
      await expect(
        column.getByRole("group", { name: "Drinks" }).getByRole("checkbox", { name: text }),
      ).toBeVisible();
      await expect
        .poll(
          async () =>
            (await grocery(page.request)).items.find((item) => item.text === text)?.category,
        )
        .toBe("beverages");
    } finally {
      await cleanUp();
    }
  });
});

test.describe("products", () => {
  test.use({ storageState: E2E_AUTH.admin, viewport: { width: 1440, height: 900 } });

  /**
   * Adds items to the Grocery list through the API, which makes their products (LST-10).
   *
   * @param page - The app, signed in.
   * @param texts - The items.
   * @returns The list's id.
   */
  async function addGroceries(page: Page, texts: readonly string[]): Promise<string> {
    const list = await grocery(page.request);
    for (const text of texts) {
      const added = await page.request.post(`/api/v1/lists/${list.id}/items`, { data: { text } });
      expect(added.status()).toBe(201);
    }
    return list.id;
  }

  /**
   * Deletes the Grocery list's items whose names start with "E2E", and the products of those names.
   *
   * @param page - The app, signed in.
   */
  async function removeGroceries(page: Page): Promise<void> {
    const list = await grocery(page.request);
    for (const item of list.items.filter((entry) => entry.text.startsWith("E2E"))) {
      await page.request.delete(`/api/v1/lists/${list.id}/items/${item.id}`);
    }
    const products = (await (await page.request.get("/api/v1/products")).json()) as {
      id: string;
      keys: string[];
    }[];
    for (const product of products.filter((entry) =>
      entry.keys.some((key) => key.startsWith("e2e")),
    )) {
      await page.request.delete(`/api/v1/products/${product.id}`);
    }
  }

  test("LST-10, LST-2: an adult files a product under another category on the Products page, and its items follow", async ({
    page,
  }) => {
    // A name no starter phrase knows, so it starts under Other and nothing else is affected.
    const text = "E2E gizmo";
    try {
      await addGroceries(page, [text]);
      // The Grocery aisles page's old address leads here (#445).
      await page.goto("/app/lists/aisles");
      await expect(page).toHaveURL(/\/app\/lists\/products$/);
      await page.goto("/app/lists");
      await page.getByRole("button", { name: "Products" }).click();
      await expect(page).toHaveURL(/\/app\/lists\/products$/);
      await page.getByLabel("Search the products").fill("gizmo");
      await page.getByLabel(`Category for ${text}`).selectOption({ label: "Household" });
      await expect(
        page.getByRole("region", { name: "Household" }).getByText(text, { exact: true }),
      ).toBeVisible();

      await page.getByRole("button", { name: "Back to the lists" }).click();
      await expect(
        page
          .getByRole("region", { name: "Grocery" })
          .getByRole("group", { name: "Household" })
          .getByRole("checkbox", { name: text }),
      ).toBeVisible();
    } finally {
      await removeGroceries(page);
    }
  });

  test("LST-10: on a phone, the Products page fits the screen, however long a product's name", async ({
    page,
  }) => {
    // Each row's category select has a label kept for screen readers; a long one once ran past the screen's edge and
    // widened the page, which a phone then showed shrunk and shifted.
    const text = "E2E prepared tomato sauce with fresh basil and oregano";
    try {
      await addGroceries(page, [text]);
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto("/app/lists/products");
      await expect(page.getByLabel(`Category for ${text}`)).toBeVisible();
      // A string expression: the E2E tsconfig has no DOM types.
      const overflowX = await page.evaluate<number>(
        "document.documentElement.scrollWidth - document.documentElement.clientWidth",
      );
      expect(overflowX).toBe(0);
    } finally {
      await removeGroceries(page);
    }
  });

  test("LST-10: renaming a product renames its items on the list, and its old name keeps finding it", async ({
    page,
  }) => {
    try {
      const listId = await addGroceries(page, ["E2E spring onions"]);
      await page.goto("/app/lists/products");
      await page.getByLabel("Search the products").fill("e2e");
      await page.getByRole("button", { name: "Options for E2E spring onions" }).click();
      await page.getByRole("menuitem", { name: "Rename" }).click();
      const rename = page.getByRole("dialog", { name: "Rename the product" });
      await rename.getByLabel("Name").fill("E2E green onions");
      await rename.getByRole("button", { name: "Rename" }).click();
      await expect(rename).toBeHidden();
      await expect(page.getByText("E2E green onions", { exact: true })).toBeVisible();
      await expect(page.getByText("Also found as e2e spring onion")).toBeVisible();

      // The old name lands on the renamed product, so both items show its new name.
      const added = await page.request.post(`/api/v1/lists/${listId}/items`, {
        data: { text: "E2E spring onions" },
      });
      expect(added.status()).toBe(201);
      await page.getByRole("button", { name: "Back to the lists" }).click();
      await expect(
        page
          .getByRole("region", { name: "Grocery" })
          .getByRole("checkbox", { name: "E2E green onions" }),
      ).toHaveCount(2);
    } finally {
      await removeGroceries(page);
    }
  });

  test("LST-10: merging two products renames the merged one's items on the list, and its names find the kept one", async ({
    page,
  }) => {
    try {
      await addGroceries(page, ["E2E scallions", "E2E spring onions"]);
      await page.goto("/app/lists/products");
      await page.getByLabel("Search the products").fill("e2e");
      await page.getByRole("button", { name: "Options for E2E scallions" }).click();
      await page.getByRole("menuitem", { name: "Merge into…" }).click();
      const merge = page.getByRole("dialog", { name: "Merge E2E scallions" });
      await merge.getByLabel("Into").selectOption({ label: "E2E spring onions" });
      await merge.getByRole("button", { name: "Merge" }).click();
      await expect(merge).toBeHidden();
      await expect(page.getByText("E2E scallions", { exact: true })).toHaveCount(0);
      await expect(page.getByText("Also found as e2e scallion")).toBeVisible();

      await page.getByRole("button", { name: "Back to the lists" }).click();
      await expect(
        page
          .getByRole("region", { name: "Grocery" })
          .getByRole("checkbox", { name: "E2E spring onions" }),
      ).toHaveCount(2);
    } finally {
      await removeGroceries(page);
    }
  });
});

/**
 * Drags by touch through the browser's own touch events, which become pointer events as a finger's would.
 *
 * @param page - The page.
 * @param from - Where the finger goes down.
 * @param from.x - Its x.
 * @param from.y - Its y.
 * @param toY - Where it lifts, straight above or below.
 */
async function touchDrag(page: Page, from: { x: number; y: number }, toY: number): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [from] });
  for (let step = 1; step <= 10; step += 1) {
    const y = from.y + ((toY - from.y) * step) / 10;
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [{ x: from.x, y }],
    });
  }
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await cdp.detach();
}

test.describe("reordering", () => {
  test.use({
    storageState: E2E_AUTH.admin,
    viewport: { width: 1440, height: 900 },
    hasTouch: true,
  });

  test("LST-3: drag Eggs above Milk with the mouse and by touch; the order survives a reload; Move to top works without dragging", async ({
    page,
  }) => {
    const id = await listWith(page, "Drag E2E", ["Eggs", "Milk", "Bread"]);
    try {
      await page.goto(`/app/lists/${id}`);
      const column = page.getByRole("region", { name: "Drag E2E" });
      const order = async () =>
        Promise.all(
          (await column.getByRole("checkbox").all()).map((box) => box.getAttribute("aria-label")),
        );
      const middle = async (name: string) => {
        const box = await column.getByRole("button", { name: `Drag ${name}` }).boundingBox();
        if (box === null) throw new Error(`No handle for ${name}.`);
        return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
      };
      const row = async (name: string) => {
        const box = await column.getByRole("checkbox", { name }).boundingBox();
        if (box === null) throw new Error(`No row for ${name}.`);
        return box;
      };
      await expect.poll(order).toEqual(["Bread", "Milk", "Eggs"]);

      // The mouse: Eggs up to just inside Milk's top, above its middle.
      const eggs = await middle("Eggs");
      await page.mouse.move(eggs.x, eggs.y);
      await page.mouse.down();
      await page.mouse.move(eggs.x, (await row("Milk")).y + 2, { steps: 10 });
      await page.mouse.up();
      await expect.poll(order).toEqual(["Bread", "Eggs", "Milk"]);
      await page.reload();
      await expect.poll(order).toEqual(["Bread", "Eggs", "Milk"]);

      // A finger: Bread down past Eggs' middle.
      const eggsRow = await row("Eggs");
      await touchDrag(page, await middle("Bread"), eggsRow.y + eggsRow.height - 2);
      await expect.poll(order).toEqual(["Eggs", "Bread", "Milk"]);

      // Without dragging.
      await column.getByRole("button", { name: "Milk: item actions" }).click();
      await page.getByRole("menuitem", { name: "Move to top" }).click();
      await expect.poll(order).toEqual(["Milk", "Eggs", "Bread"]);
      await expect
        .poll(async () =>
          (await board(page.request))
            .find((list) => list.id === id)
            ?.items.map((item) => item.text),
        )
        .toEqual(["Milk", "Eggs", "Bread"]);
    } finally {
      await page.request.delete(`/api/v1/lists/${id}`);
    }
  });
});

test.describe("sharing", () => {
  test.use({ storageState: E2E_AUTH.admin, viewport: { width: 1440, height: 900 } });

  test("LST-6: the downloaded Markdown matches the list", async ({ page }) => {
    const id = await listWith(page, "Party E2E", ["Balloons", "Candles", "Cake"]);
    try {
      // Twelve balloons, and the cake already got: a shared list carries what is still to get.
      const items = (await board(page.request)).find((list) => list.id === id)?.items ?? [];
      for (const [text, data] of [
        ["Balloons", { quantity: 12 }],
        ["Cake", { checked: true }],
      ] as const) {
        const item = items.find((entry) => entry.text === text);
        const patched = await page.request.patch(`/api/v1/lists/${id}/items/${item?.id ?? ""}`, {
          data,
        });
        expect(patched.status(), await patched.text()).toBe(200);
      }
      await page.goto(`/app/lists/${id}`);
      await page.getByRole("button", { name: "Party E2E: list actions" }).click();
      await page.getByRole("menuitem", { name: "Share…" }).click();
      // Chromium on Linux has no share sheet, so the dialog opens.
      const dialog = page.getByRole("dialog", { name: "Share Party E2E" });
      await expect(dialog.getByLabel("The list as text")).toHaveValue(
        "Party E2E\n\n• Candles\n• 12 Balloons\n",
      );
      const [download] = await Promise.all([
        page.waitForEvent("download"),
        // A button since the dialog makes the file from the text it shows (#1399).
        dialog.getByRole("button", { name: "Download .md" }).click(),
      ]);
      expect(download.suggestedFilename()).toBe("Party E2E.md");
      const chunks: Buffer[] = [];
      for await (const chunk of await download.createReadStream()) chunks.push(chunk as Buffer);
      expect(Buffer.concat(chunks).toString("utf8")).toBe(
        "# Party E2E\n\n- [ ] Candles\n- [ ] 12 Balloons\n",
      );
    } finally {
      await page.request.delete(`/api/v1/lists/${id}`);
    }
  });
});

test.describe("stores", () => {
  test.use({ storageState: E2E_AUTH.admin, viewport: { width: 1440, height: 900 } });

  test("LST-9: an adult moves a category up, labels its aisle, and saves the layout", async ({
    page,
  }) => {
    const name = "E2E market";
    const stores = async () =>
      (await (await page.request.get("/api/v1/stores")).json()) as {
        id: string;
        name: string;
        layout: { category: string; aisleLabel: string | null }[];
      }[];
    const cleanUp = async () => {
      for (const store of (await stores()).filter((entry) => entry.name.startsWith("E2E"))) {
        await page.request.delete(`/api/v1/stores/${store.id}`);
      }
    };
    try {
      const added = await page.request.post("/api/v1/stores", { data: { name } });
      expect(added.status()).toBe(201);
      await page.goto("/app/lists/stores");
      const card = page.getByRole("region", { name });
      // A new store walks the default order, Fruit and vegetables first; Bakery goes ahead of it.
      await card.getByRole("button", { name: "Move Bakery up" }).click();
      await card.getByLabel("Aisle for Bakery").fill("Aisle 2");
      await card.getByRole("button", { name: "Save layout" }).click();
      await expect(card.getByRole("button", { name: "Save layout" })).toBeDisabled();
      await expect(
        card
          .getByRole("list", { name: `The layout of ${name}` })
          .getByRole("listitem")
          .first(),
      ).toContainText("Bakery");
      await expect
        .poll(async () => (await stores()).find((entry) => entry.name === name)?.layout[0])
        .toEqual({ category: "bakery", aisleLabel: "Aisle 2" });
    } finally {
      await cleanUp();
    }
  });

  test("LST-9: a list shown for a store follows its order and aisle labels, without another store's items", async ({
    page,
  }) => {
    const created = await page.request.post("/api/v1/lists", {
      data: { name: "E2E shop run", color: "lime", icon: "🛒", type: "grocery" },
    });
    expect(created.status(), await created.text()).toBe(201);
    const { id } = (await created.json()) as { id: string };
    const store = async (data: object) => {
      const response = await page.request.post("/api/v1/stores", { data });
      expect(response.status(), await response.text()).toBe(201);
      return ((await response.json()) as { id: string }).id;
    };
    const shopId = await store({
      name: "E2E shop",
      layout: [{ category: "household", aisleLabel: "Aisle 1" }],
    });
    const clubId = await store({ name: "E2E club" });
    try {
      for (const text of ["Bananas", "Paper towels", "Dish soap"]) {
        const added = await page.request.post(`/api/v1/lists/${id}/items`, { data: { text } });
        expect(added.status(), await added.text()).toBe(201);
      }
      await page.goto(`/app/lists/${id}`);
      const column = page.getByRole("region", { name: "E2E shop run" });

      // Dish soap is for the club only, set in its editor; the row names the store.
      await column.getByRole("button", { name: "Dish soap: item actions" }).click();
      await page.getByRole("menuitem", { name: "Edit" }).click();
      const editor = page.getByRole("dialog", { name: "Edit Dish soap" });
      await editor.getByLabel("Store").selectOption({ label: "E2E club" });
      await editor.getByLabel("Item").press("Enter");
      await expect(editor).toHaveCount(0);
      // The row: the check's parent (the store picker has an option of the same name).
      await expect(column.getByRole("checkbox", { name: "Dish soap" }).locator("..")).toContainText(
        "E2E club",
      );
      await expect
        .poll(async () => {
          const items = (await board(page.request)).find((list) => list.id === id)?.items ?? [];
          return items.find((item) => item.text === "Dish soap")?.storeId;
        })
        .toBe(clubId);

      // Shown for the shop: its household aisle first, labelled, and the club's dish soap left out.
      const showFor = column.getByLabel("Show E2E shop run for");
      await showFor.selectOption({ label: "E2E shop" });
      const headings = column.getByRole("heading", { level: 3 });
      await expect(headings.first()).toHaveText("Household Aisle 1");
      await expect(headings.nth(1)).toHaveText("Fruit and vegetables");
      await expect(column.getByRole("checkbox", { name: "Paper towels" })).toBeVisible();
      await expect(column.getByRole("checkbox", { name: "Dish soap" })).toHaveCount(0);

      // This device remembers it.
      await page.reload();
      await expect(showFor).toHaveValue(shopId);
      await expect(column.getByRole("checkbox", { name: "Dish soap" })).toHaveCount(0);
      await showFor.selectOption({ label: "All stores" });
      await expect(column.getByRole("checkbox", { name: "Dish soap" })).toBeVisible();
    } finally {
      await page.request.delete(`/api/v1/lists/${id}`);
      await page.request.delete(`/api/v1/stores/${shopId}`);
      await page.request.delete(`/api/v1/stores/${clubId}`);
    }
  });

  test("LST-9: guacamole set to a store on the Products page is quick-added for it, and shows in its view of the list", async ({
    page,
  }) => {
    const text = "E2E guacamole";
    const made = await page.request.post("/api/v1/stores", { data: { name: "E2E Costco" } });
    expect(made.status(), await made.text()).toBe(201);
    const storeId = ((await made.json()) as { id: string }).id;
    const list = await grocery(page.request);
    const products = async () =>
      (await (await page.request.get("/api/v1/products")).json()) as {
        id: string;
        name: string;
        storeId?: string | null;
        keys: string[];
      }[];
    try {
      // The product, made by an item that is then deleted, so the quick add below is the only one on the list.
      const added = await page.request.post(`/api/v1/lists/${list.id}/items`, { data: { text } });
      expect(added.status(), await added.text()).toBe(201);
      const { id: firstId } = (await added.json()) as { id: string };
      await page.request.delete(`/api/v1/lists/${list.id}/items/${firstId}`);

      await page.goto("/app/lists/products");
      await page.getByLabel("Search the products").fill("guacamole");
      await page.getByLabel(`Store for ${text}`).selectOption({ label: "E2E Costco" });
      await expect
        .poll(async () => (await products()).find((entry) => entry.name === text)?.storeId)
        .toBe(storeId);

      await page.getByRole("button", { name: "Back to the lists" }).click();
      const column = page.getByRole("region", { name: "Grocery" });
      const field = page.getByLabel("Add an item to Grocery");
      await field.fill(text);
      await field.press("Enter");
      await expect
        .poll(async () => {
          const items = (await grocery(page.request)).items.filter((item) => item.text === text);
          return items.map((item) => item.storeId);
        })
        .toEqual([storeId]);
      // The row names its store, and the list shown for that store keeps it.
      await expect(column.getByRole("checkbox", { name: text }).locator("..")).toContainText(
        "E2E Costco",
      );
      await column.getByLabel("Show Grocery for").selectOption({ label: "E2E Costco" });
      await expect(column.getByRole("checkbox", { name: text })).toBeVisible();
    } finally {
      const after = await grocery(page.request);
      for (const item of after.items.filter((entry) => entry.text === text)) {
        await page.request.delete(`/api/v1/lists/${after.id}/items/${item.id}`);
      }
      for (const product of (await products()).filter((entry) =>
        entry.keys.some((key) => key.startsWith("e2e guacamole")),
      )) {
        await page.request.delete(`/api/v1/products/${product.id}`);
      }
      await page.request.delete(`/api/v1/stores/${storeId}`);
    }
  });

  test("LST-9: an adult adds a store, renames it, and deletes it", async ({ page }) => {
    const name = "E2E corner shop";
    const stores = async () =>
      (await (await page.request.get("/api/v1/stores")).json()) as { id: string; name: string }[];
    const cleanUp = async () => {
      for (const store of (await stores()).filter((entry) => entry.name.startsWith("E2E"))) {
        await page.request.delete(`/api/v1/stores/${store.id}`);
      }
    };
    try {
      await page.goto("/app/lists/stores");
      await page.getByLabel("Store name").fill(name);
      await page.getByRole("button", { name: "Add store" }).click();
      await expect(page.getByRole("region", { name })).toBeVisible();

      await page.getByRole("button", { name: `Options for ${name}` }).click();
      await page.getByRole("menuitem", { name: "Rename" }).click();
      const rename = page.getByRole("dialog", { name: "Rename the store" });
      await rename.getByLabel("Store name").fill("E2E village shop");
      await rename.getByRole("button", { name: "Rename" }).click();
      await expect(page.getByRole("region", { name: "E2E village shop" })).toBeVisible();

      await page.getByRole("button", { name: "Options for E2E village shop" }).click();
      await page.getByRole("menuitem", { name: "Delete" }).click();
      await page
        .getByRole("alertdialog", { name: "Delete E2E village shop?" })
        .getByRole("button", { name: "Delete" })
        .click();
      await expect(page.getByRole("region", { name: "E2E village shop" })).toHaveCount(0);
      await expect
        .poll(async () => (await stores()).some((entry) => entry.name.startsWith("E2E")))
        .toBe(false);
    } finally {
      await cleanUp();
    }
  });
});
