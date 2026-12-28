// todos.spec.ts: the To-dos section on the runtime image: to-dos under their due headings with their list's name and
// chip, not on Lists, choosing a list or a person, Done, adding, editing, and deleting to-dos, and the lists' editor.

import { expect, test, type Browser } from "@playwright/test";
import { E2E_BASE_URL, expectOnDisplay, pairDisplay } from "./display.ts";
import { E2E_AUTH, householdDay } from "./household.ts";

test.use({ storageState: E2E_AUTH.admin, viewport: { width: 1440, height: 900 } });

test("LST-8: to-dos stand under their due headings in To-dos, not on Lists, and Done takes the checked", async ({
  page,
}) => {
  const created = await page.request.post("/api/v1/lists", {
    data: { name: "Jobs E2E", color: "teal", icon: "✅", type: "todo" },
  });
  expect(created.status(), await created.text()).toBe(201);
  const list = (await created.json()) as { id: string };
  const add = async (text: string, extra: Record<string, unknown> = {}) => {
    const response = await page.request.post(`/api/v1/lists/${list.id}/items`, {
      data: { text, ...extra },
    });
    expect(response.status(), await response.text()).toBe(201);
  };
  try {
    await add("Gutters E2E");
    await add("Vet E2E", { dueDate: householdDay(-1) });
    await add("Library E2E", { dueDate: householdDay(0) });
    await add("Lawn E2E", { dueDate: householdDay(1), note: "The back garden too" });

    await page.goto("/app/lists");
    await expect(page.getByRole("region", { name: "Grocery" })).toBeVisible();
    await expect(page.getByRole("region", { name: "Jobs E2E" })).toHaveCount(0);
    await page
      .getByRole("navigation", { name: "Sections" })
      .getByRole("link", { name: "To-dos" })
      .click();
    await expect(page).toHaveURL(/\/app\/todos$/);

    // Each to-do under its heading, naming its list; the overdue one with its chip, the note under the text.
    const under = (heading: string) => page.getByRole("region", { name: heading, exact: true });
    await expect(under("Overdue").getByRole("checkbox", { name: "Vet E2E" })).toBeVisible();
    await expect(under("Overdue")).toContainText("Overdue: Yesterday");
    await expect(under("Today").getByRole("checkbox", { name: "Library E2E" })).toBeVisible();
    await expect(under("Tomorrow").getByRole("checkbox", { name: "Lawn E2E" })).toBeVisible();
    await expect(under("Tomorrow")).toContainText("The back garden too");
    await expect(under("No date").getByRole("checkbox", { name: "Gutters E2E" })).toBeVisible();
    await expect(under("No date")).toContainText("Jobs E2E");

    // A to-do list's Lists address comes to To-dos, narrowed to it.
    await page.goto(`/app/lists/${list.id}`);
    await expect(page).toHaveURL(new RegExp(`/app/todos/${list.id}$`));
    await expect(page.getByRole("heading", { name: "Jobs E2E", level: 1 })).toBeVisible();

    // Checked, a to-do goes to Done; Clear empties it, and Undo puts it back.
    await page.getByRole("checkbox", { name: "Gutters E2E" }).click();
    const done = page.getByRole("button", { name: "Done (1)" });
    await expect(done).toBeVisible();
    await page.getByRole("button", { name: "Clear" }).click();
    await expect(done).toHaveCount(0);
    await page.getByRole("button", { name: "Undo" }).click();
    await expect(done).toBeVisible();
  } finally {
    await page.request.delete(`/api/v1/lists/${list.id}`);
  }
});

test("LST-8: quick add puts a dated to-do for someone on the chosen list, the editor changes its note and adds a person, and Undo brings it back", async ({
  page,
}) => {
  const made: string[] = [];
  const list = async (name: string) => {
    const response = await page.request.post("/api/v1/lists", {
      data: { name, color: "teal", icon: "✅", type: "todo" },
    });
    expect(response.status(), await response.text()).toBe(201);
    const { id } = (await response.json()) as { id: string };
    made.push(id);
    return id;
  };
  const items = async (id: string) => {
    const response = await page.request.get("/api/v1/lists");
    const lists = (await response.json()) as {
      id: string;
      items: {
        text: string;
        dueDate: string | null;
        note: string | null;
        assigneeIds: string[];
      }[];
    }[];
    return lists.find((one) => one.id === id)?.items ?? [];
  };
  try {
    await list("House E2E");
    const errands = await list("Errands E2E");
    await page.goto("/app/todos");

    // Several lists' to-dos stand together, so quick add asks which list; the day is tomorrow. The choices stand
    // beside the field on a page this wide.
    await page.getByLabel("List", { exact: true }).selectOption({ label: "Errands E2E" });
    await page.getByRole("button", { name: "Due No date" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Tomorrow", exact: true }).click();
    // Under Everyone it's for no one until someone is ticked (LST-8).
    await page.getByRole("button", { name: "For no one" }).click();
    await page.getByRole("menuitemcheckbox", { name: "Kit" }).click();
    await page.keyboard.press("Escape");
    const field = page.getByRole("textbox", { name: "Add a to-do to Errands E2E" });
    await field.fill("Post the parcel E2E");
    await field.press("Enter");
    const tomorrow = page.getByRole("region", { name: "Tomorrow", exact: true });
    await expect(tomorrow.getByRole("checkbox", { name: "Post the parcel E2E" })).toBeVisible();
    await expect(tomorrow).toContainText("Errands E2E");
    await expect(tomorrow.getByRole("img", { name: "Kit" })).toBeVisible();
    await expect(page.getByRole("button", { name: "For no one" })).toBeVisible();
    await expect
      .poll(async () => items(errands))
      .toEqual([
        expect.objectContaining({
          text: "Post the parcel E2E",
          dueDate: householdDay(1),
          note: null,
        }),
      ]);

    // The menu's Edit opens the editor; Enter in a one-line field saves the note.
    await page.getByRole("button", { name: "Post the parcel E2E: item actions" }).click();
    await page.getByRole("menuitem", { name: "Edit" }).click();
    const editor = page.getByRole("dialog", { name: "Edit Post the parcel E2E" });
    // A to-do has no amount or unit (#618).
    await expect(editor.getByLabel("Amount")).toHaveCount(0);
    await expect(editor.getByLabel("Unit")).toHaveCount(0);
    await editor.getByLabel("Note").fill("At the post office");
    // Escape in the due day's picker closes the picker alone: its grid is in a popup outside the editor (#1386).
    await editor.getByRole("button", { name: "Choose the due date" }).click();
    const days = page.getByRole("grid");
    await expect(days).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(days).toHaveCount(0);
    await expect(editor).toBeVisible();
    // A second person joins Kit: a to-do's picker takes everyone pressed.
    await editor.getByRole("group", { name: "For" }).getByRole("button", { name: "Sam" }).click();
    await editor.getByLabel("Item").press("Enter");
    await expect(editor).toHaveCount(0);
    await expect(tomorrow).toContainText("At the post office");
    await expect(tomorrow.getByRole("img", { name: "Sam" })).toBeVisible();
    await expect(tomorrow.getByRole("img", { name: "Kit" })).toBeVisible();
    await expect.poll(async () => (await items(errands))[0]?.note).toBe("At the post office");
    await expect.poll(async () => (await items(errands))[0]?.assigneeIds.length).toBe(2);

    // Deleted, it goes; Undo puts it back, note and all.
    await page.getByRole("button", { name: "Post the parcel E2E: item actions" }).click();
    await page.getByRole("menuitem", { name: "Delete" }).click();
    await expect(page.getByRole("checkbox", { name: "Post the parcel E2E" })).toHaveCount(0);
    await page.getByRole("button", { name: "Undo" }).click();
    await expect(tomorrow.getByRole("checkbox", { name: "Post the parcel E2E" })).toBeVisible();
    await expect(tomorrow).toContainText("At the post office");
  } finally {
    for (const id of made) await page.request.delete(`/api/v1/lists/${id}`);
  }
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  test("LST-8: a to-do's editor opens without the keyboard, stays open when the keyboard is put away, and ends with Cancel or Save", async ({
    page,
  }) => {
    const created = await page.request.post("/api/v1/lists", {
      data: { name: "Phone jobs E2E", color: "teal", icon: "✅", type: "todo" },
    });
    expect(created.status(), await created.text()).toBe(201);
    const list = (await created.json()) as { id: string };
    const items = async () => {
      const response = await page.request.get("/api/v1/lists");
      const lists = (await response.json()) as {
        id: string;
        items: { text: string; note: string | null }[];
      }[];
      return lists.find((one) => one.id === list.id)?.items ?? [];
    };
    try {
      const added = await page.request.post(`/api/v1/lists/${list.id}/items`, {
        data: { text: "Call the plumber E2E", dueDate: householdDay(0) },
      });
      expect(added.status(), await added.text()).toBe(201);
      await page.goto(`/app/todos/${list.id}`);
      // A phone starts on the signed-in member's own to-dos, and this one is no one's.
      await page.getByRole("button", { name: "Everyone", exact: true }).click();
      const editor = page.getByRole("dialog", { name: "Edit Call the plumber E2E" });
      const open = async () => {
        await page.getByRole("button", { name: "Call the plumber E2E: item actions" }).click();
        await page.getByRole("menuitem", { name: "Edit" }).click();
        await expect(editor).toBeVisible();
      };

      // The editor takes the focus itself, so no field raises the keyboard over the rest of it.
      await open();
      await expect(editor).toBeFocused();
      // A field's focus going nowhere, as when iOS puts the keyboard away, leaves the editor open.
      const text = editor.getByLabel("Item");
      await text.fill("Call the boiler engineer E2E");
      await text.blur();
      await expect(editor).toBeVisible();
      // Cancel leaves the text as it was.
      await editor.getByRole("button", { name: "Cancel", exact: true }).tap();
      await expect(editor).toHaveCount(0);
      await expect(page.getByRole("checkbox", { name: "Call the plumber E2E" })).toBeVisible();

      // Save saves.
      await open();
      await editor.getByLabel("Note").fill("Ask about the boiler");
      await editor.getByRole("button", { name: "Save", exact: true }).tap();
      await expect(editor).toHaveCount(0);
      await expect
        .poll(async () => (await items())[0])
        .toEqual(
          expect.objectContaining({ text: "Call the plumber E2E", note: "Ask about the boiler" }),
        );
    } finally {
      await page.request.delete(`/api/v1/lists/${list.id}`);
    }
  });
});

test("LST-8: a to-do list is made, renamed, and deleted in To-dos", async ({ page }) => {
  const leftovers = async () => {
    const response = await page.request.get("/api/v1/lists");
    const lists = (await response.json()) as { id: string; name: string; type: string }[];
    return lists.filter((list) => list.name.startsWith("Garden E2E"));
  };
  try {
    await page.goto("/app/todos");
    await page.getByRole("button", { name: "New to-do list" }).click();
    await expect(page).toHaveURL(/\/app\/todos\/new$/);
    const editor = page.getByRole("dialog", { name: "New to-do list" });
    // To-dos makes to-do lists only, so the editor offers no type, and is worded for one (#1405).
    await expect(editor.getByRole("button", { name: "Other" })).toHaveCount(0);
    await editor.getByLabel("Name").fill("Garden E2E");
    await editor.getByRole("button", { name: "Create list" }).click();
    await expect(editor).toHaveCount(0);
    // Made, it opens: its own page, a to-do list on the board.
    await expect(page.getByRole("heading", { name: "Garden E2E", level: 1 })).toBeVisible();
    const [made] = await leftovers();
    expect(made).toMatchObject({ name: "Garden E2E", type: "todo" });
    await expect(page).toHaveURL(new RegExp(`/app/todos/${made?.id ?? ""}$`));

    await page.getByRole("button", { name: "Garden E2E: list actions" }).click();
    await page.getByRole("menuitem", { name: "Edit list" }).click();
    await expect(page).toHaveURL(new RegExp(`/app/todos/${made?.id ?? ""}/edit$`));
    const edit = page.getByRole("dialog", { name: "Edit Garden E2E" });
    await edit.getByLabel("Name").fill("Garden E2E plot");
    await edit.getByRole("button", { name: "Save" }).click();
    await expect(page.getByRole("heading", { name: "Garden E2E plot", level: 1 })).toBeVisible();

    await page.getByRole("button", { name: "Garden E2E plot: list actions" }).click();
    await page.getByRole("menuitem", { name: "Delete list" }).click();
    await page
      .getByRole("alertdialog", { name: "Delete Garden E2E plot?" })
      .getByRole("button", { name: "Delete list" })
      .click();
    await expect(page).toHaveURL(/\/app\/todos$/);
    await expect.poll(async () => (await leftovers()).length).toBe(0);
  } finally {
    for (const list of await leftovers()) await page.request.delete(`/api/v1/lists/${list.id}`);
  }
});

test("LST-8: the list panel narrows the page and its address, and All to-dos widens it again", async ({
  page,
}) => {
  const created = await page.request.post("/api/v1/lists", {
    data: { name: "Panel E2E", color: "teal", icon: "✅", type: "todo" },
  });
  expect(created.status(), await created.text()).toBe(201);
  const { id } = (await created.json()) as { id: string };
  try {
    await page.goto("/app/todos");
    // A desktop has room for the panel, so no chips.
    const panel = page.getByRole("navigation", { name: "Which to-dos" });
    await expect(panel.getByRole("link", { name: "All to-dos" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    await expect(page.getByRole("group", { name: "Which to-dos" })).toBeHidden();

    await panel.getByRole("link", { name: "Panel E2E" }).click();
    await expect(page).toHaveURL(new RegExp(`/app/todos/${id}$`));
    await expect(page.getByRole("heading", { name: "Panel E2E", level: 1 })).toBeVisible();
    await expect(panel.getByRole("link", { name: "Panel E2E" })).toHaveAttribute(
      "aria-current",
      "page",
    );

    await panel.getByRole("link", { name: "All to-dos" }).click();
    await expect(page).toHaveURL(/\/app\/todos$/);
  } finally {
    await page.request.delete(`/api/v1/lists/${id}`);
  }
});

/**
 * Pairs a display with one to-do list, turns its Today panel on or off, and opens To-dos.
 *
 * @param browser - The test's browser.
 * @param name - The display's name, also its list's.
 * @param size - The display's viewport.
 * @param size.width - Its width.
 * @param size.height - Its height.
 * @returns The admin's context, the display's, its page, the list's id, and a setter for the Today panel.
 */
async function todosDisplay(
  browser: Browser,
  name: string,
  size: { width: number; height: number },
) {
  const admin = await browser.newContext({ baseURL: E2E_BASE_URL, storageState: E2E_AUTH.admin });
  const display = await pairDisplay(browser, name, size);
  const created = await admin.request.post("/api/v1/lists", {
    data: { name, color: "teal", icon: "✅", type: "todo" },
  });
  expect(created.status(), await created.text()).toBe(201);
  const listId = ((await created.json()) as { id: string }).id;
  const devices = (await (await admin.request.get("/api/v1/devices")).json()) as {
    id: string;
    name: string;
    settings: Record<string, unknown>;
  }[];
  const device = devices.find((d) => d.name === name);
  if (device === undefined) throw new Error("The display is paired.");
  const setTodayPanel = async (todayPanel: boolean) => {
    const response = await admin.request.patch(`/api/v1/devices/${device.id}`, {
      data: { settings: { ...device.settings, todayPanel } },
    });
    expect(response.status(), await response.text()).toBe(200);
  };
  const wall = await display.newPage();
  const close = async () => {
    await admin.request.delete(`/api/v1/lists/${listId}`);
    await display.close();
    await admin.close();
  };
  return { wall, listId, setTodayPanel, close };
}

test("LST-8: on a 1920×1080 display the list panel shows, and chips take its place beside the Today panel", async ({
  browser,
}) => {
  const { wall, listId, setTodayPanel, close } = await todosDisplay(browser, "Todo panel E2E", {
    width: 1920,
    height: 1080,
  });
  try {
    await wall.goto("/display/todos");
    const panel = wall.getByRole("navigation", { name: "Which to-dos" });
    const chips = wall.getByRole("group", { name: "Which to-dos" });
    await expect(panel).toBeVisible();
    await expect(chips).toBeHidden();
    await panel.getByRole("link", { name: "Todo panel E2E" }).click();
    await expectOnDisplay(wall);
    await expect(wall).toHaveURL(new RegExp(`/display/todos/${listId}$`));

    // The Today panel's 20rem leaves the screen under 56rem across: the screen, not the viewport, decides.
    await setTodayPanel(true);
    await wall.goto("/display/todos");
    await expect(wall.getByRole("complementary", { name: "Today" })).toBeVisible();
    await expect(chips).toBeVisible();
    await expect(panel).toBeHidden();
    await chips.getByRole("button", { name: "Todo panel E2E" }).click();
    await expectOnDisplay(wall);
    await expect(wall).toHaveURL(new RegExp(`/display/todos/${listId}$`));
    await expect(chips.getByRole("button", { name: "Todo panel E2E" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  } finally {
    await close();
  }
});

test("LST-8: at 1280×800 with the Today panel on, To-dos offers chips and nothing overflows", async ({
  browser,
}) => {
  const { wall, setTodayPanel, close } = await todosDisplay(browser, "Todo chips E2E", {
    width: 1280,
    height: 800,
  });
  try {
    await setTodayPanel(true);
    await wall.goto("/display/todos");
    await expect(wall.getByRole("complementary", { name: "Today" })).toBeVisible();
    await expect(wall.getByRole("group", { name: "Which to-dos" })).toBeVisible();
    // A string expression: the E2E tsconfig has no DOM types.
    const overflowX = await wall.evaluate<number>(
      "document.documentElement.scrollWidth - document.documentElement.clientWidth",
    );
    expect(overflowX).toBe(0);
  } finally {
    await close();
  }
});

test("LST-8: Sam's chip shows Sam's to-dos from two lists, one shared with another, checking one there, and a phone starts on its own", async ({
  page,
}) => {
  const me = (await (await page.request.get("/api/v1/me")).json()) as { member: { id: string } };
  const members = (await (await page.request.get("/api/v1/members")).json()) as {
    id: string;
    name: string;
  }[];
  const sam = members.find((member) => member.name === "Sam");
  if (sam === undefined) throw new Error("The E2E household has Sam.");
  const made: string[] = [];
  const list = async (name: string, items: { text: string; assigneeIds: string[] }[]) => {
    const response = await page.request.post("/api/v1/lists", {
      data: { name, color: "teal", icon: "✅", type: "todo" },
    });
    expect(response.status(), await response.text()).toBe(201);
    const { id } = (await response.json()) as { id: string };
    made.push(id);
    for (const item of items) {
      const added = await page.request.post(`/api/v1/lists/${id}/items`, { data: item });
      expect(added.status(), await added.text()).toBe(201);
    }
  };
  try {
    await list("House E2E", [
      { text: "Paint the gate E2E", assigneeIds: [sam.id] },
      { text: "Fix the tap E2E", assigneeIds: [] },
      // For two people, it is under each of them (LST-8).
      { text: "Plan the party E2E", assigneeIds: [sam.id, me.member.id] },
    ]);
    await list("Errands E2E", [
      { text: "Post the parcel E2E", assigneeIds: [sam.id] },
      { text: "Book the vet E2E", assigneeIds: [me.member.id] },
    ]);

    // A desktop starts on Everyone.
    await page.goto("/app/todos");
    const people = page.getByRole("group", { name: "Whose to-dos" });
    await expect(people.getByRole("button", { name: "Everyone" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expect(page.getByRole("checkbox", { name: "Fix the tap E2E" })).toBeVisible();

    await people.getByRole("button", { name: "Sam" }).click();
    await expect(page).toHaveURL(new RegExp(`/app/todos\\?member=${sam.id}$`));
    await expect(page.getByRole("checkbox", { name: "Paint the gate E2E" })).toBeVisible();
    await expect(page.getByRole("checkbox", { name: "Post the parcel E2E" })).toBeVisible();
    await expect(page.getByRole("checkbox", { name: "Plan the party E2E" })).toBeVisible();
    await expect(page.getByRole("checkbox", { name: "Fix the tap E2E" })).toHaveCount(0);
    await expect(page.getByRole("checkbox", { name: "Book the vet E2E" })).toHaveCount(0);

    // Checked under Sam's chip, it goes to Sam's Done.
    await page.getByRole("checkbox", { name: "Post the parcel E2E" }).click();
    await expect(page.getByRole("button", { name: "Done (1)" })).toBeVisible();

    // A phone starts on the signed-in member's own.
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/app/todos");
    await expect(page.getByRole("checkbox", { name: "Book the vet E2E" })).toBeVisible();
    await expect(page.getByRole("checkbox", { name: "Plan the party E2E" })).toBeVisible();
    await expect(page.getByRole("checkbox", { name: "Paint the gate E2E" })).toHaveCount(0);
    await page
      .getByRole("group", { name: "Whose to-dos" })
      .getByRole("button", { name: "Everyone" })
      .click();
    await expect(page).toHaveURL(/\/app\/todos\?member=everyone$/);
    await expect(page.getByRole("checkbox", { name: "Paint the gate E2E" })).toBeVisible();
  } finally {
    for (const id of made) await page.request.delete(`/api/v1/lists/${id}`);
  }
});
