// chores.spec.ts: the Chores screen on the runtime image: checking off and undoing in the app and on displays, a task
// kept off displays (#535), checking off offline, chores made, changed, and deleted, and the screen on a tablet.

import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { E2E_BASE_URL, expectOnDisplay, pairDisplay } from "./display.ts";
import { E2E_ADMIN, E2E_AUTH, householdDay } from "./household.ts";
import { startLocalOrigin } from "./local-origin.ts";
import { cacheSaved } from "./offline-cache.ts";

test.use({ storageState: E2E_AUTH.admin, viewport: { width: 1440, height: 900 } });

/**
 * The household's members by name.
 *
 * @param request - A request context signed in as the admin.
 * @returns Each member's id by name.
 */
async function membersByName(request: APIRequestContext): Promise<Record<string, string>> {
  const members = (await (await request.get("/api/v1/members")).json()) as {
    id: string;
    name: string;
  }[];
  return Object.fromEntries(members.map((member) => [member.name, member.id]));
}

/**
 * Adds a chore through the API, starting today.
 *
 * @param request - A request context signed in as the admin.
 * @param body - The chore.
 * @returns Its id.
 */
async function addChore(
  request: APIRequestContext,
  body: Record<string, unknown>,
): Promise<string> {
  const response = await request.post("/api/v1/chores", {
    data: { rrule: "FREQ=DAILY", startsOn: householdDay(0), ...body },
  });
  expect(response.status(), await response.text()).toBe(201);
  return ((await response.json()) as { id: string }).id;
}

/**
 * Deletes every chore with a title, as a test's clean-up.
 *
 * @param request - A request context signed in as the admin.
 * @param title - The title.
 */
async function deleteChoresTitled(request: APIRequestContext, title: string): Promise<void> {
  const chores = (await (await request.get("/api/v1/chores")).json()) as {
    id: string;
    title: string;
  }[];
  for (const chore of chores.filter((entry) => entry.title === title)) {
    await request.delete(`/api/v1/chores/${chore.id}`);
  }
}

/**
 * A member's points, the sum of their ledger.
 *
 * @param page - The app, signed in.
 * @param memberId - The member.
 * @returns The balance.
 */
async function balance(page: Page, memberId: string): Promise<number> {
  return (
    (await (await page.request.get(`/api/v1/members/${memberId}/balance`)).json()) as {
      balance: number;
    }
  ).balance;
}

test("CHR-3, RWD-1: a chore checked off in the app earns its points, and undone gives them back", async ({
  page,
}) => {
  const ids = await membersByName(page.request);
  const admin = ids[E2E_ADMIN.name] ?? "";
  const chore = await addChore(page.request, {
    title: "Water the plants E2E",
    points: 3,
    assigneeIds: [admin],
  });
  try {
    const before = await balance(page, admin);
    await page.goto("/app/chores");
    const column = page.getByRole("region", { name: E2E_ADMIN.name, exact: true });
    const check = column.getByRole("checkbox", { name: "Water the plants E2E" });
    await check.click();
    await expect(check).toHaveAttribute("aria-checked", "true");
    await expect(column).toContainText(`${E2E_ADMIN.name},`);
    await expect.poll(() => balance(page, admin)).toBe(before + 3);
    // Tapped again, it's undone and the points go back.
    await check.click();
    await expect(check).toHaveAttribute("aria-checked", "false");
    await expect.poll(() => balance(page, admin)).toBe(before);
  } finally {
    await page.request.delete(`/api/v1/chores/${chore}`);
  }
});

test("DASH-1, CHR-3: a chore is checked off on Home's card in the app, and on a display's Home, and undone", async ({
  page,
  browser,
}) => {
  const ids = await membersByName(page.request);
  const admin = ids[E2E_ADMIN.name] ?? "";
  const chore = await addChore(page.request, {
    title: "Feed the fish E2E",
    points: 2,
    assigneeIds: [admin],
  });
  try {
    const before = await balance(page, admin);
    await page.goto("/app");
    const card = page.getByRole("region", { name: "Chores", exact: true });
    const check = card.getByRole("checkbox", { name: "Feed the fish E2E" });
    await check.click();
    await expect(check).toHaveAttribute("aria-checked", "true");
    await expect.poll(() => balance(page, admin)).toBe(before + 2);
    await check.click();
    await expect(check).toHaveAttribute("aria-checked", "false");
    await expect.poll(() => balance(page, admin)).toBe(before);

    // A display's Home credits the member whose chore it is, as their column on Chores does.
    const display = await pairDisplay(browser, "Home chores E2E");
    const wall = await display.newPage();
    await wall.goto("/display");
    const wallCheck = wall
      .getByRole("region", { name: "Chores", exact: true })
      .getByRole("checkbox", { name: "Feed the fish E2E" });
    await wallCheck.click();
    await expect(wallCheck).toHaveAttribute("aria-checked", "true");
    await expectOnDisplay(wall);
    await expect.poll(() => balance(page, admin)).toBe(before + 2);
    await display.close();
  } finally {
    await page.request.delete(`/api/v1/chores/${chore}`);
  }
});

test("CHR-3: a display credits the column tapped, asks who did anyone's and moves it under them, and leaves out a task kept off displays", async ({
  browser,
}) => {
  const admin = await browser.newContext({ baseURL: E2E_BASE_URL, storageState: E2E_AUTH.admin });
  const ids = await membersByName(admin.request);
  const kit = ids.Kit ?? "";
  const sam = ids.Sam ?? "";
  const made = [
    await addChore(admin.request, { title: "Make your bed E2E", points: 2, assigneeIds: [kit] }),
    await addChore(admin.request, { title: "Feed the fish E2E", dueTimes: ["07:30"] }),
    await addChore(admin.request, {
      title: "Vitamins E2E",
      dueTimes: ["08:00"],
      assigneeIds: [sam],
      showOnDisplay: false,
    }),
  ];
  const display = await pairDisplay(browser, "Chores E2E", { width: 1920, height: 1080 });
  try {
    const wall = await display.newPage();
    await wall.goto("/display/chores");
    await wall
      .getByRole("region", { name: "Kit", exact: true })
      .getByRole("checkbox", { name: "Make your bed E2E" })
      .click();
    await expectOnDisplay(wall);
    const app = await admin.newPage();
    await expect.poll(() => balance(app, kit)).toBeGreaterThanOrEqual(2);

    // Anyone's: the display asks who did it, and credits them.
    await wall
      .getByRole("region", { name: "Anyone" })
      .getByRole("checkbox", { name: "Feed the fish E2E" })
      .click();
    const who = wall.getByRole("dialog", { name: "Who did it?" });
    await who.getByRole("button", { name: "Sam" }).click();
    await expect(who).toBeHidden();
    // Done, it shows under Sam, who did it (#1188).
    const sams = wall.getByRole("region", { name: "Sam", exact: true });
    await expect(sams.getByRole("checkbox", { name: "Feed the fish E2E" })).toBeChecked();
    await expect(sams).toContainText("Sam,");
    await expect(
      wall
        .getByRole("region", { name: "Anyone" })
        .getByRole("checkbox", { name: "Feed the fish E2E" }),
    ).toHaveCount(0);

    // The vitamins stay in the app (#535).
    await expect(wall.getByText("Vitamins E2E")).toHaveCount(0);
    await app.goto("/app/chores");
    await expect(
      app.getByRole("region", { name: "Sam", exact: true }).getByText("Vitamins E2E"),
    ).toBeVisible();
  } finally {
    for (const id of made) await admin.request.delete(`/api/v1/chores/${id}`);
    await display.close();
    await admin.close();
  }
});

// DSP-8's acceptance for chores: checked off with the server gone, a chore shows done at once, marked as waiting, and
// lands once within 5 seconds of the display being back in touch.
test("CHR-3, DSP-8: a chore checked off offline on a display reaches the server once, soon after reconnecting", async ({
  browser,
  baseURL,
}) => {
  test.skip(
    process.env.PLAYWRIGHT_WS_ENDPOINT === undefined,
    "Needs the remote browser, whose localhost reaches this process.",
  );
  // The reconnect after the server comes back can wait out the stream's backoff, up to a minute.
  test.setTimeout(180_000);
  const origin = await startLocalOrigin(baseURL ?? "");
  const admin = await browser.newContext({ baseURL: E2E_BASE_URL, storageState: E2E_AUTH.admin });
  const kit = (await membersByName(admin.request)).Kit ?? "";
  const title = "Tidy the shoes E2E";
  const chore = await addChore(admin.request, { title, points: 4, assigneeIds: [kit] });
  // The ledger's entries for this chore: one per completion that landed.
  const credited = async () =>
    (
      (await (await admin.request.get(`/api/v1/members/${kit}/ledger?limit=100`)).json()) as {
        entries: { refId: string | null }[];
      }
    ).entries.filter((entry) => entry.refId?.startsWith(`${chore}/`) === true);
  const paired = await pairDisplay(browser, "Chores offline E2E", { width: 1920, height: 1080 });
  const context = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
  try {
    await context.addCookies(
      (await paired.cookies()).map((cookie) => ({ ...cookie, domain: "localhost", secure: false })),
    );
    const page = await context.newPage();
    await page.goto(`${origin.url}/display/chores`);
    const check = page
      .getByRole("region", { name: "Kit", exact: true })
      .getByRole("checkbox", { name: title });
    await expect(check).toBeVisible({ timeout: 30_000 });
    await page.evaluate("navigator.serviceWorker.ready.then(() => true)");
    await expect.poll(() => cacheSaved(page, title)).toBe(true);

    // The server goes; the display notices, and the chore is checked off anyway.
    origin.setReachable(false);
    const offline = page.getByRole("status").filter({ hasText: /^Offline/ });
    await expect(offline).toBeVisible({ timeout: 15_000 });
    await check.click();
    await expect(check).toHaveAttribute("aria-checked", "true");
    await expect(page.locator("[data-pending]", { hasText: title })).toBeVisible();
    expect(await credited()).toHaveLength(0);

    // The server comes back; once the display is in touch again (the badge goes), the write lands within 5 seconds.
    origin.setReachable(true);
    await expect(offline).toHaveCount(0, { timeout: 90_000 });
    await expect.poll(async () => (await credited()).length, { timeout: 5000 }).toBe(1);
    await expect(page.locator("[data-pending]", { hasText: title })).toHaveCount(0);
    await expect(check).toHaveAttribute("aria-checked", "true");
  } finally {
    await admin.request.delete(`/api/v1/chores/${chore}`);
    await context.close();
    await paired.close();
    await admin.close();
    await origin.stop();
  }
});

test("CHR-1: an adult adds a chore with two times in the app, and it shows as two cards on the day", async ({
  page,
}) => {
  const title = "Water the herbs E2E";
  try {
    await page.goto("/app/chores");
    await page.getByRole("button", { name: "Add chore" }).click();
    const editor = page.getByRole("dialog", { name: "New chore" });
    await editor.getByLabel("Title").fill(title);
    for (const time of ["07:30", "18:00"]) {
      await editor.getByLabel("Add a time").fill(time);
      await editor.getByRole("button", { name: "Add", exact: true }).click();
    }
    await editor.getByRole("button", { name: "Save" }).click();
    await expect(editor).toBeHidden();
    // Anyone's, as nobody was picked; one card per time.
    await expect(
      page.getByRole("region", { name: "Anyone" }).getByRole("checkbox", { name: title }),
    ).toHaveCount(2);
  } finally {
    await deleteChoresTitled(page.request, title);
  }
});

test("CHR-1, MEM-1: a display changes a chore after an adult's PIN, and deleting it asks first", async ({
  browser,
}) => {
  const admin = await browser.newContext({ baseURL: E2E_BASE_URL, storageState: E2E_AUTH.admin });
  const kit = (await membersByName(admin.request)).Kit ?? "";
  const chore = await addChore(admin.request, { title: "Make the bed E2E", assigneeIds: [kit] });
  const display = await pairDisplay(browser, "Chore editor E2E", { width: 1920, height: 1080 });
  try {
    const page = await display.newPage();
    await page.goto("/display/chores");
    await page.getByRole("button", { name: "Edit Make the bed E2E" }).click();
    // A display changes chores only behind an adult's PIN: the admin's avatar, then the pad.
    const unlock = page.getByRole("dialog", { name: "Who's unlocking?" });
    await unlock.getByRole("button", { name: E2E_ADMIN.name }).click();
    for (const digit of E2E_ADMIN.pin) {
      await page.getByRole("button", { name: digit, exact: true }).click();
    }
    await page.getByRole("button", { name: "Unlock", exact: true }).click();
    const editor = page.getByRole("dialog", { name: "Edit chore" });
    await editor.getByLabel("Title").fill("Make the beds E2E");
    await editor.getByRole("button", { name: "Save" }).click();
    await expect(editor).toBeHidden();
    await expectOnDisplay(page);
    const column = page.getByRole("region", { name: "Kit", exact: true });
    await expect(column.getByRole("checkbox", { name: "Make the beds E2E" })).toBeVisible();

    // Still unlocked, the editor opens at once; Delete asks before it goes.
    await page.getByRole("button", { name: "Edit Make the beds E2E" }).click();
    await page
      .getByRole("dialog", { name: "Edit chore" })
      .getByRole("button", { name: "Delete" })
      .click();
    const confirm = page.getByRole("alertdialog", { name: /^Delete .Make the beds E2E.\?$/ });
    await confirm.getByRole("button", { name: "Delete" }).click();
    await expect(column.getByRole("checkbox", { name: "Make the beds E2E" })).toHaveCount(0);
  } finally {
    await admin.request.delete(`/api/v1/chores/${chore}`);
    await display.close();
    await admin.close();
  }
});

test("CHR-1: a chore due only on another day is found under All chores, and edited there", async ({
  page,
}) => {
  const tomorrow = householdDay(1);
  const code = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"][
    new Date(`${tomorrow}T12:00:00Z`).getUTCDay()
  ];
  const chore = await addChore(page.request, {
    title: "Wash the car E2E",
    rrule: `FREQ=WEEKLY;BYDAY=${code ?? "MO"}`,
  });
  try {
    await page.goto("/app/chores");
    await expect(page.getByRole("checkbox", { name: "Wash the car E2E" })).toHaveCount(0);
    await page.getByRole("button", { name: "All chores" }).click();
    await expect(page).toHaveURL(/\/app\/chores\/all$/);
    await page.getByRole("button", { name: /Wash the car E2E/ }).click();
    const editor = page.getByRole("dialog", { name: "Edit chore" });
    await editor.getByLabel("Title").fill("Wash the van E2E");
    await editor.getByRole("button", { name: "Save" }).click();
    await expect(editor).toBeHidden();
    await expect(page.getByRole("button", { name: /Wash the van E2E/ })).toBeVisible();
  } finally {
    await page.request.delete(`/api/v1/chores/${chore}`);
  }
});

test("CHR-1, RWD-1: a child's chore done on a display waits for approval, and an adult's approval credits its points", async ({
  browser,
}) => {
  const admin = await browser.newContext({ baseURL: E2E_BASE_URL, storageState: E2E_AUTH.admin });
  const kit = (await membersByName(admin.request)).Kit ?? "";
  const title = "Tidy your room E2E";
  const chore = await addChore(admin.request, {
    title,
    points: 3,
    assigneeIds: [kit],
    requiresApproval: true,
  });
  const display = await pairDisplay(browser, "Approvals E2E", { width: 1920, height: 1080 });
  try {
    const wall = await display.newPage();
    await wall.goto("/display/chores");
    const column = wall.getByRole("region", { name: "Kit", exact: true });
    await column.getByRole("checkbox", { name: title }).click();
    await expect(column).toContainText("Waiting for approval");

    const app = await admin.newPage();
    const before = await balance(app, kit);
    await app.goto("/app/chores");
    const approve = app.getByRole("button", { name: `Approve Kit: ${title}` });
    await approve.click();
    await expect.poll(() => balance(app, kit)).toBe(before + 3);
    await expect(approve).toHaveCount(0);
  } finally {
    await admin.request.delete(`/api/v1/chores/${chore}`);
    await display.close();
    await admin.close();
  }
});

test("RWD-1, RWD-2: an adult's bonus with a note shows in the member's points and their column", async ({
  page,
}) => {
  const kit = (await membersByName(page.request)).Kit ?? "";
  const before = await balance(page, kit);
  const note = "Tidied up without being asked E2E";
  try {
    await page.goto("/app/chores");
    await page.getByRole("button", { name: "Points", exact: true }).click();
    await expect(page).toHaveURL(/\/app\/chores\/points$/);
    const card = page.getByRole("region", { name: "Kit", exact: true });
    await card.getByRole("button", { name: "Bonus" }).click();
    const dialog = page.getByRole("dialog", { name: "Bonus for Kit" });
    await dialog.getByLabel("What for").fill(note);
    await dialog.getByRole("button", { name: "Give 5 stars" }).click();
    await expect(dialog).toBeHidden();
    await expect(card).toContainText(`Bonus: ${note}`);
    await expect.poll(() => balance(page, kit)).toBe(before + 5);

    await page.getByRole("button", { name: "Chores" }).click();
    await expect(page.getByRole("region", { name: "Kit", exact: true })).toContainText(
      `★ ${String(before + 5)}`,
    );
  } finally {
    // The ledger is append-only: a penalty puts the balance back for the tests after.
    await page.request.post("/api/v1/points/adjustments", {
      data: { memberId: kit, delta: -5, note: "E2E clean-up" },
    });
  }
});

test("CHR-5, RWD-1: a routine on a display runs a step at a time, and its last step earns its stars", async ({
  browser,
}) => {
  const admin = await browser.newContext({ baseURL: E2E_BASE_URL, storageState: E2E_AUTH.admin });
  const kit = (await membersByName(admin.request)).Kit ?? "";
  const created = await admin.request.post("/api/v1/routines", {
    data: {
      memberId: kit,
      name: "Bedtime E2E",
      windowStart: "00:00",
      windowEnd: "23:59",
      points: 2,
      steps: [
        { title: "Pyjamas on", emoji: "👕" },
        { title: "Brush teeth", emoji: "🦷" },
      ],
    },
  });
  expect(created.status(), await created.text()).toBe(201);
  const routine = (await created.json()) as { id: string };
  const display = await pairDisplay(browser, "Routine E2E", { width: 1920, height: 1080 });
  try {
    const app = await admin.newPage();
    const before = await balance(app, kit);
    const wall = await display.newPage();
    await wall.goto("/display/chores");
    const card = wall
      .getByRole("region", { name: "Kit", exact: true })
      .getByRole("region", { name: "Bedtime E2E" });
    await card.getByRole("button", { name: "Start" }).click();
    const mode = wall.getByRole("dialog", { name: "Kit's Bedtime E2E" });
    await expect(mode).toContainText("Pyjamas on");
    await mode.getByRole("button", { name: "Done" }).click();
    await expect(mode).toContainText("Brush teeth");
    await mode.getByRole("button", { name: "Done" }).click();
    await expect(mode).toContainText("All done!");
    await expect.poll(() => balance(app, kit)).toBe(before + 2);
    await mode.getByRole("button", { name: "Finish" }).click();
    await expect(card).toContainText("2 of 2 steps");
  } finally {
    await admin.request.delete(`/api/v1/routines/${routine.id}`);
    await display.close();
    await admin.close();
  }
});

// DSP-8's acceptance for routines, as for chores: a step marked with the server gone shows at once, marked as waiting,
// and lands once within 5 seconds of the display being back in touch.
test("CHR-5, DSP-8: a routine's step marked offline on a display reaches the server once, soon after reconnecting", async ({
  browser,
  baseURL,
}) => {
  test.skip(
    process.env.PLAYWRIGHT_WS_ENDPOINT === undefined,
    "Needs the remote browser, whose localhost reaches this process.",
  );
  // The reconnect after the server comes back can wait out the stream's backoff, up to a minute.
  test.setTimeout(180_000);
  const origin = await startLocalOrigin(baseURL ?? "");
  const admin = await browser.newContext({ baseURL: E2E_BASE_URL, storageState: E2E_AUTH.admin });
  const kit = (await membersByName(admin.request)).Kit ?? "";
  const created = await admin.request.post("/api/v1/routines", {
    data: {
      memberId: kit,
      name: "Shoes E2E",
      windowStart: "00:00",
      windowEnd: "23:59",
      steps: [
        { title: "Shoes on", emoji: "👟" },
        { title: "Coat on", emoji: "🧥" },
      ],
    },
  });
  expect(created.status(), await created.text()).toBe(201);
  const routine = (await created.json()) as { id: string };
  // How many of its steps the server has as done today.
  const doneOnServer = async () => {
    const day = (await (
      await admin.request.get(`/api/v1/chores/occurrences?date=${householdDay(0)}`)
    ).json()) as {
      columns: {
        memberId: string;
        routines: { routineId: string; completedStepIds: string[] }[];
      }[];
    };
    return (
      day.columns
        .find((column) => column.memberId === kit)
        ?.routines.find((entry) => entry.routineId === routine.id)?.completedStepIds.length ?? 0
    );
  };
  const paired = await pairDisplay(browser, "Routine offline E2E", { width: 1920, height: 1080 });
  const context = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
  try {
    await context.addCookies(
      (await paired.cookies()).map((cookie) => ({ ...cookie, domain: "localhost", secure: false })),
    );
    const page = await context.newPage();
    await page.goto(`${origin.url}/display/chores`);
    const card = page
      .getByRole("region", { name: "Kit", exact: true })
      .getByRole("region", { name: "Shoes E2E" });
    await expect(card).toBeVisible({ timeout: 30_000 });
    await page.evaluate("navigator.serviceWorker.ready.then(() => true)");
    await expect.poll(() => cacheSaved(page, "Shoes E2E")).toBe(true);

    origin.setReachable(false);
    const offline = page.getByRole("status").filter({ hasText: /^Offline/ });
    await expect(offline).toBeVisible({ timeout: 15_000 });
    await card.getByRole("button", { name: "Start" }).click();
    const mode = page.getByRole("dialog", { name: "Kit's Shoes E2E" });
    await mode.getByRole("button", { name: "Done" }).click();
    await expect(mode).toContainText("Coat on");
    await mode.getByRole("button", { name: "Close" }).click();
    await expect(page.locator("[data-pending]", { hasText: "Shoes E2E" })).toBeVisible();
    await expect(card).toContainText("1 of 2 steps");
    expect(await doneOnServer()).toBe(0);

    origin.setReachable(true);
    await expect(offline).toHaveCount(0, { timeout: 90_000 });
    await expect.poll(doneOnServer, { timeout: 5000 }).toBe(1);
    await expect(page.locator("[data-pending]", { hasText: "Shoes E2E" })).toHaveCount(0);
  } finally {
    await admin.request.delete(`/api/v1/routines/${routine.id}`);
    await context.close();
    await paired.close();
    await admin.close();
    await origin.stop();
  }
});

test("CHR-5: an adult adds a routine with three steps under All chores, and it shows in the member's column", async ({
  page,
}) => {
  const name = "Evening E2E";
  try {
    await page.goto("/app/chores/all");
    await page.getByRole("button", { name: "Add routine" }).click();
    const editor = page.getByRole("dialog", { name: "New routine" });
    await editor.getByLabel("Whose routine").selectOption({ label: "Kit" });
    await editor.getByLabel("Name").fill(name);
    for (const [index, title] of ["Bath", "Pyjamas on", "Story"].entries()) {
      if (index > 0) await editor.getByRole("button", { name: "Add a step" }).click();
      await editor.getByLabel(`Step ${String(index + 1)}`, { exact: true }).fill(title);
    }
    await editor.getByRole("button", { name: "Save" }).click();
    await expect(editor).toBeHidden();
    await expect(page.getByRole("button", { name: new RegExp(name) })).toContainText("3 steps");

    await page.goto("/app/chores");
    await expect(
      page.getByRole("region", { name: "Kit", exact: true }).getByRole("region", { name }),
    ).toContainText("0 of 3 steps");
  } finally {
    const routines = (await (await page.request.get("/api/v1/routines")).json()) as {
      id: string;
      name: string;
    }[];
    for (const routine of routines.filter((entry) => entry.name === name)) {
      await page.request.delete(`/api/v1/routines/${routine.id}`);
    }
  }
});

// SPEC Section 13: completing a column's last chore plays a short celebration over that column (THM-2).
test("THM-2, CHR-3: a column's last chore done on a display celebrates over that column", async ({
  browser,
}) => {
  const admin = await browser.newContext({ baseURL: E2E_BASE_URL, storageState: E2E_AUTH.admin });
  const sam = (await membersByName(admin.request)).Sam ?? "";
  // Sam's only chore today, so doing it finishes the column.
  const chore = await addChore(admin.request, { title: "Water the ferns E2E", assigneeIds: [sam] });
  const display = await pairDisplay(browser, "Celebration E2E", { width: 1920, height: 1080 });
  try {
    const wall = await display.newPage();
    await wall.goto("/display/chores");
    const column = wall.getByRole("region", { name: "Sam", exact: true });
    // Counted once the day has loaded: before, there are no checks at all.
    await expect(column.getByRole("checkbox", { name: "Water the ferns E2E" })).toBeVisible();
    const open = await column.getByRole("checkbox", { checked: false }).count();
    test.skip(open !== 1, "Sam has other chores today, so this one isn't the last.");
    await column.getByRole("checkbox", { name: "Water the ferns E2E" }).click();
    await expect(column.locator("[data-celebration]")).toHaveCount(1);
    await expect(wall.getByRole("status").filter({ hasText: "All done, Sam!" })).toHaveCount(1);
    await expect(column.locator("[data-celebration]")).toHaveCount(0, { timeout: 5000 });
  } finally {
    await admin.request.delete(`/api/v1/chores/${chore}`);
    await display.close();
    await admin.close();
  }
});

test("CHR-6: a chore missed yesterday shows on its member's card in the History", async ({
  page,
}) => {
  const kit = (await membersByName(page.request)).Kit ?? "";
  const chore = await addChore(page.request, {
    title: "Feed the fish E2E",
    startsOn: householdDay(-1),
    assigneeIds: [kit],
  });
  try {
    await page.goto("/app/chores");
    await page.getByRole("button", { name: "History", exact: true }).click();
    await expect(page).toHaveURL(/\/app\/chores\/history$/);
    // The E2E household's week starts on Monday: on a Monday, yesterday was last week.
    if (new Date(`${householdDay(0)}T12:00:00Z`).getUTCDay() === 1) {
      await page.getByRole("button", { name: "Previous week" }).click();
    }
    await expect(page.getByRole("region", { name: "Kit", exact: true })).toContainText(
      "Feed the fish E2E",
    );
  } finally {
    await page.request.delete(`/api/v1/chores/${chore}`);
  }
});

// DASH's acceptance: what one screen does reaches another's Home live, the chores card among them.
test("DASH-1, CHR-3: a chore done elsewhere shows on a display's Home chores card within seconds", async ({
  browser,
}) => {
  const admin = await browser.newContext({ baseURL: E2E_BASE_URL, storageState: E2E_AUTH.admin });
  const kit = (await membersByName(admin.request)).Kit ?? "";
  const chore = await addChore(admin.request, {
    title: "Hang up the coat E2E",
    assigneeIds: [kit],
  });
  const display = await pairDisplay(browser, "Home chores E2E", { width: 1920, height: 1080 });
  try {
    const wall = await display.newPage();
    await wall.goto("/display");
    const ring = wall
      .getByRole("region", { name: "Home" })
      .getByRole("region", { name: "Chores" })
      // Each member's chores are a section under their heading (#694).
      .getByRole("region", { name: "Kit", exact: true })
      // The ring, by its words: the member's avatar is an image too.
      .getByRole("img", { name: /done$/ });
    await expect(ring).toHaveAttribute("aria-label", /^\d+ of \d+ done$/);
    const [done = 0, total = 0] = ((await ring.getAttribute("aria-label")) ?? "")
      .split(/ of | done/)
      .map(Number);
    const response = await admin.request.post(
      `/api/v1/chores/${chore}/occurrences/${householdDay(0)}/complete`,
      { data: { memberId: kit } },
    );
    expect(response.status(), await response.text()).toBe(200);
    await expect(ring).toHaveAttribute(
      "aria-label",
      `${String(done + 1)} of ${String(total)} done`,
      {
        timeout: 2000,
      },
    );
  } finally {
    await admin.request.delete(`/api/v1/chores/${chore}`);
    await display.close();
    await admin.close();
  }
});

test("CHR-3, APP-2: on a tablet the Chores board scrolls within itself, and the page never runs past the screen (#614, #761)", async ({
  browser,
}) => {
  /**
   * How far the page runs past the screen's right edge.
   *
   * @param page - The page.
   * @returns The overflow in pixels; 0 when the page fits.
   */
  const overflow = (page: Page) =>
    page.evaluate<number>(
      "document.documentElement.scrollWidth - document.documentElement.clientWidth",
    );
  for (const viewport of [
    { width: 768, height: 1024 },
    { width: 820, height: 1180 },
    { width: 1024, height: 768 },
    { width: 1180, height: 820 },
  ]) {
    const app = await browser.newContext({
      baseURL: E2E_BASE_URL,
      storageState: E2E_AUTH.admin,
      viewport,
    });
    const page = await app.newPage();
    await page.goto("/app/chores");
    await expect(page.getByRole("region", { name: "Chores" })).toBeVisible();
    expect(await overflow(page), `the app at ${String(viewport.width)} px`).toBe(0);
    // Nor below its foot: the shell is pinned to the viewport, so only the screen scrolls, never the document (#761).
    expect(
      await page.evaluate<number>(
        "document.documentElement.scrollHeight - document.documentElement.clientHeight",
      ),
      `the app's height at ${String(viewport.width)} px`,
    ).toBe(0);
    await app.close();

    const display = await pairDisplay(browser, `Tablet ${String(viewport.width)}`, viewport);
    const screen = await display.newPage();
    await screen.goto("/display/chores");
    await expect(screen.getByRole("region", { name: "Chores" })).toBeVisible();
    expect(await overflow(screen), `a display at ${String(viewport.width)} px`).toBe(0);
    await display.close();
  }
});
