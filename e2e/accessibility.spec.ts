// accessibility.spec.ts: axe on every main screen on the runtime image (SPEC Section 8.13): the app, sign-in, the phone,
// and the wall display, in both themes.

// The desktop app covers every calendar view, the event detail and editor, the Meals week and editor, the Lists,
// To-dos, Displays, and Family; the wall display every view, the event detail and editor, the keyboard, the Lists,
// To-dos, and the PIN pad at the four display sizes. Each is checked with axe (WCAG 2.2 AA) once it has settled. A week
// of fixed events, lists, meals, and chores, and a frozen clock, give every screen something to show. The
// "accessibility" project runs it right after setup, before the other tests change the household. The screenshot
// baselines it once compared were removed (#796).

import { AxeBuilder } from "@axe-core/playwright";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { freezeClock } from "./clock.ts";
import { setRecipeImport, startRecipeSite } from "./recipe-site.ts";
import { forecastAround, serveWeather } from "./weather.ts";
import { STORAGE_OK, serveStorage } from "./storage.ts";
import { E2E_BASE_URL, pairDisplay } from "./display.ts";
import { E2E_ADMIN, E2E_AUTH } from "./household.ts";

/** The frozen "now": a Wednesday morning in the household's zone (Europe/London is UTC in February). */
const NOW = "2032-02-11T10:30:00Z";
/** The colour themes (THM-4), as `PALETTE_NAMES` in packages/shared/src/design-tokens.ts lists them. */
const PALETTE_NAMES = [
  "linen",
  "sage",
  "nora",
  "harbor",
  "dusk",
  "contrast",
  "spring",
  "summer",
  "autumn",
  "winter",
] as const;
/** A fixed forecast from NOW, so the headers show the weather and Piano's detail its hour's forecast (CAL-3). */
const WEATHER = forecastAround(new Date(NOW));

/** The DSP-6 sizes. */
const DISPLAY_SIZES = [
  { width: 1280, height: 800 },
  { width: 1920, height: 1080 },
  { width: 2560, height: 1440 },
  { width: 1080, height: 1920 },
] as const;

const THEMES = ["light", "dark"] as const;

/** The views the display shows, as `?view=` takes them. */
const VIEWS = ["week", "day", "schedule", "month", "multiweek"] as const;

/** The title every fixed event carries, so a leftover from a failed run can be found and removed. */
const SUFFIX = " ·";

/**
 * Creates the week of events the screens show, in the week of 9 February 2032: timed, overlapping, all-day,
 * multi-day, one for nobody, and one for everyone. Removes leftovers from an earlier failed run first.
 *
 * @param page - A page signed in as the admin.
 * @returns The created events' ids.
 */
async function seed(page: Page): Promise<string[]> {
  const range = "start=2032-01-26T00:00:00Z&end=2032-03-08T00:00:00Z";
  const existing = (await (await page.request.get(`/api/v1/events?${range}`)).json()) as {
    eventId: string;
    title: string;
  }[];
  for (const occurrence of existing) {
    if (occurrence.title.endsWith(SUFFIX)) {
      await page.request.delete(`/api/v1/events/${occurrence.eventId}`);
    }
  }
  const members = (await (await page.request.get("/api/v1/members")).json()) as {
    id: string;
    name: string;
  }[];
  const id = (name: string) => {
    const member = members.find((candidate) => candidate.name === name);
    if (member === undefined) throw new Error(`No member ${name}.`);
    return member.id;
  };
  const [jo, sam, kit] = [id(E2E_ADMIN.name), id("Sam"), id("Kit")];
  const timed = (title: string, day: number, start: string, end: string, memberIds: string[]) => ({
    title: `${title}${SUFFIX}`,
    memberIds,
    when: {
      allDay: false,
      start: `2032-02-${String(day).padStart(2, "0")}T${start}:00Z`,
      end: `2032-02-${String(day).padStart(2, "0")}T${end}:00Z`,
      tzid: "Europe/London",
    },
  });
  const allDay = (title: string, start: string, end: string, memberIds: string[]) => ({
    title: `${title}${SUFFIX}`,
    memberIds,
    when: { allDay: true, startDate: start, endDate: end },
  });
  const events = [
    timed("Swim club", 9, "07:30", "08:30", [kit]),
    timed("School run", 9, "08:15", "08:45", [jo, kit]),
    timed("Dentist", 10, "10:00", "11:00", [jo, kit]),
    timed("Team call", 10, "14:00", "15:30", [sam]),
    timed("Piano", 11, "16:00", "16:45", [kit]),
    timed("Book club", 11, "19:30", "21:00", [jo]),
    allDay("Half term", "2032-02-11", "2032-02-14", []),
    timed("Yoga", 12, "18:00", "19:00", [sam]),
    timed("Bins out", 12, "19:00", "19:15", []),
    timed("Pizza night", 13, "18:30", "20:00", [jo, sam, kit]),
    timed("Football", 14, "10:00", "11:30", [kit, sam]),
    timed("Birthday party", 14, "14:00", "16:00", [kit]),
    allDay("Grandma visits", "2032-02-15", "2032-02-16", [jo, sam, kit]),
  ];
  const ids: string[] = [];
  for (const data of events) {
    const response = await page.request.post("/api/v1/events", { data });
    expect(response.status(), await response.text()).toBe(201);
    ids.push(((await response.json()) as { id: string }).id);
  }
  return ids;
}

/** What {@link seedLists} made, for removing afterwards. */
interface SeededLists {
  readonly groceryId: string;
  readonly itemIds: string[];
  readonly listId: string;
}

/**
 * Fills the Lists and To-dos screens (LST-1, LST-8): items on the Grocery list across four aisles, one for Kit and one
 * checked, and a to-do list whose to-dos fall under every due heading against the frozen clock (Wednesday 11 February
 * 2032), one done. Removes leftovers from an earlier failed run first.
 *
 * @param page - A page signed in as the admin.
 * @returns What was made.
 */
async function seedLists(page: Page): Promise<SeededLists> {
  type Board = {
    id: string;
    name: string;
    isDefaultGrocery: boolean;
    items: { id: string; text: string }[];
  }[];
  const lists = (await (await page.request.get("/api/v1/lists")).json()) as Board;
  const grocery = lists.find((list) => list.isDefaultGrocery);
  if (grocery === undefined) throw new Error("Setup makes a Grocery list.");
  for (const list of lists.filter((entry) => entry.name.endsWith(SUFFIX))) {
    await page.request.delete(`/api/v1/lists/${list.id}`);
  }
  for (const item of grocery.items.filter((entry) => entry.text.endsWith(SUFFIX))) {
    await page.request.delete(`/api/v1/lists/${grocery.id}/items/${item.id}`);
  }
  const members = (await (await page.request.get("/api/v1/members")).json()) as {
    id: string;
    name: string;
  }[];
  const [kit, sam] = ["Kit", "Sam"].map((name) => {
    const id = members.find((member) => member.name === name)?.id;
    if (id === undefined) throw new Error(`The E2E household has ${name}.`);
    return id;
  });
  const add = async (listId: string, text: string, extra: Record<string, unknown> = {}) => {
    const response = await page.request.post(`/api/v1/lists/${listId}/items`, {
      data: { text: `${text}${SUFFIX}`, ...extra },
    });
    expect(response.status(), await response.text()).toBe(201);
    return ((await response.json()) as { id: string }).id;
  };
  const checkOff = async (listId: string, itemId: string) => {
    const response = await page.request.patch(`/api/v1/lists/${listId}/items/${itemId}`, {
      data: { checked: true },
    });
    expect(response.status(), await response.text()).toBe(200);
  };
  const itemIds = [
    await add(grocery.id, "Sourdough"),
    await add(grocery.id, "Chopped tomatoes", { quantity: 2 }),
    await add(grocery.id, "Eggs", { quantity: 12 }),
    await add(grocery.id, "Milk", { quantity: 2, unit: "l", assigneeIds: [kit] }),
    await add(grocery.id, "Spinach"),
    await add(grocery.id, "Bananas", { quantity: 6 }),
  ];
  const apples = await add(grocery.id, "Apples");
  await checkOff(grocery.id, apples);
  itemIds.push(apples);
  const created = await page.request.post("/api/v1/lists", {
    data: { name: `Weekend jobs${SUFFIX}`, color: "sky", icon: "🧹", type: "todo" },
  });
  expect(created.status(), await created.text()).toBe(201);
  const listId = ((await created.json()) as { id: string }).id;
  await add(listId, "Clear the gutters");
  await add(listId, "Renew the passports", { dueDate: "2032-03-01" });
  await add(listId, "Wash the windows", { dueDate: "2032-02-14" });
  await add(listId, "Clean the car", { dueDate: "2032-02-12", note: "Inside and out" });
  // For two people (LST-8): the row shows both avatars.
  await add(listId, "Mow the lawn", {
    assigneeIds: [kit, sam],
    dueDate: "2032-02-11",
    dueTime: "18:00",
  });
  await add(listId, "Call the plumber", {
    dueDate: "2032-02-10",
    note: "Ask about the boiler too",
  });
  await checkOff(listId, await add(listId, "Feed the fish"));
  return { groceryId: grocery.id, itemIds, listId };
}

/**
 * Imports the chicken from e2e/recipe-site.ts, as most recipes arrive (#251), with its photo.
 *
 * @param page - A page signed in as the admin.
 * @returns The recipe's id.
 */
async function importChicken(page: Page): Promise<string> {
  const site = await startRecipeSite();
  const was = await setRecipeImport(page.request, true);
  try {
    const imported = await page.request.post("/api/v1/recipes/import-url", {
      data: { url: site.page("wprm-yoast-graph.html") },
    });
    expect(imported.status(), await imported.text()).toBe(201);
    const { recipe } = (await imported.json()) as { recipe: { id: string } };
    // The site's port is random, so the link is fixed at once, as the display's recipe page draws it as a QR code
    // (#253). The title takes the suffix this spec cleans up by.
    const fixed = await page.request.patch(`/api/v1/recipes/${recipe.id}`, {
      data: {
        title: `Lemon roast chicken${SUFFIX}`,
        sourceUrl: "https://recipes.example.com/lemon-roast-chicken",
        tags: ["dinner", "sunday"],
        favorite: true,
        notes: "Rest it before carving; the juices make the gravy.",
      },
    });
    expect(fixed.status(), await fixed.text()).toBe(200);
    // The admin's own rating, each member's since #1804.
    const rated = await page.request.put(`/api/v1/recipes/${recipe.id}/rating`, {
      data: { stars: 5 },
    });
    expect(rated.status(), await rated.text()).toBe(200);
    return recipe.id;
  } finally {
    await setRecipeImport(page.request, was);
    await site.close();
  }
}

/** What {@link seedMeals} made, for removing afterwards. */
interface SeededMeals {
  readonly entryIds: string[];
  readonly recipeIds: string[];
}

/**
 * Fills the Meals screens (MEAL-1): two recipes from fixed links on recipes.example.com (no photos, so nothing is
 * fetched), and a week of meals in the week of 9 February 2032, recipes and free text, one for Kit. Removes leftovers
 * from an earlier failed run first.
 *
 * @param page - A page signed in as the admin.
 * @returns What was made.
 */
async function seedMeals(page: Page): Promise<SeededMeals> {
  const recipes = (await (await page.request.get("/api/v1/recipes")).json()) as {
    id: string;
    title: string;
  }[];
  for (const recipe of recipes.filter((entry) => entry.title.endsWith(SUFFIX))) {
    await page.request.delete(`/api/v1/recipes/${recipe.id}`);
  }
  const week = (await (await page.request.get("/api/v1/meal-plan?week=2032-02-09")).json()) as {
    entries: { id: string; freeText: string | null }[];
  };
  for (const entry of week.entries) await page.request.delete(`/api/v1/meal-entries/${entry.id}`);
  const recipe = async (
    title: string,
    slug: string,
    { stars, ...fields }: Record<string, unknown> & { stars?: number },
  ) => {
    const created = await page.request.post("/api/v1/recipes", {
      data: {
        title: `${title}${SUFFIX}`,
        sourceUrl: `https://recipes.example.com/${slug}`,
        ...fields,
      },
    });
    expect(created.status(), await created.text()).toBe(201);
    const { id } = (await created.json()) as { id: string };
    if (stars !== undefined) {
      // The admin's own rating, each member's since #1804.
      const rated = await page.request.put(`/api/v1/recipes/${id}/rating`, { data: { stars } });
      expect(rated.status(), await rated.text()).toBe(200);
    }
    return id;
  };
  // Whole recipes, for the box and the detail (#249): the chicken imported from a link with its photo (#251), the
  // curry typed in.
  const recipeIds = [
    await importChicken(page),
    await recipe("Chickpea curry", "chickpea-curry", {
      servings: 4,
      totalMinutes: 35,
      ingredientLines: ["2 × 400 g cans chickpeas", "400 ml coconut milk", "1 onion"],
      steps: [{ text: "Soften the onion, add the rest, and simmer for 20 minutes." }],
      tags: ["dinner", "vegan"],
      stars: 4,
    }),
  ];
  // Two Made it entries for the chicken (#344). The server allows no day after its own today, while the browser's
  // clock is frozen in 2032, so these are fixed past days and the page reads "5 years ago", the same on every run.
  for (const cook of [
    { date: "2026-09-20", note: "Twenty minutes uncovered at the end for crispy skin." },
    { date: "2026-06-14", note: null },
  ]) {
    const made = await page.request.post(`/api/v1/recipes/${recipeIds[0] ?? ""}/cooks`, {
      data: cook,
    });
    expect(made.status(), await made.text()).toBe(201);
  }
  const slots = (await (await page.request.get("/api/v1/meal-slots")).json()) as {
    id: string;
    kind: string;
  }[];
  const slotOf = (kind: string) => slots.find((slot) => slot.kind === kind)?.id;
  const members = (await (await page.request.get("/api/v1/members")).json()) as {
    id: string;
    name: string;
  }[];
  const kit = members.find((member) => member.name === "Kit")?.id;
  const entryIds: string[] = [];
  for (const [date, kind, meal] of [
    ["2032-02-09", "dinner", { recipeId: recipeIds[0], memberIds: kit === undefined ? [] : [kit] }],
    ["2032-02-10", "breakfast", { freeText: `Porridge${SUFFIX}` }],
    ["2032-02-11", "lunch", { freeText: `Sandwiches${SUFFIX}` }],
    ["2032-02-11", "dinner", { recipeId: recipeIds[1] }],
    ["2032-02-13", "dinner", { freeText: `Takeaway pizza${SUFFIX}` }],
  ] as const) {
    const created = await page.request.post("/api/v1/meal-entries", {
      data: { date, slotId: slotOf(kind), ...meal },
    });
    expect(created.status(), await created.text()).toBe(201);
    entryIds.push(((await created.json()) as { id: string }).id);
  }
  return { entryIds, recipeIds };
}

/** What {@link seedChores} made, for the clean-up. */
interface SeededChores {
  readonly choreIds: readonly string[];
  readonly routineId: string;
}

/**
 * Chores for the checks (CHR-3, CHR-5): one or two for each member on the frozen day, anyone's cats twice, and
 * Kit's morning routine. Nothing is done: the server refuses a day after its own today, which the frozen day is.
 *
 * @param page - A page signed in as the admin.
 * @returns What was made.
 */
async function seedChores(page: Page): Promise<SeededChores> {
  const members = (await (await page.request.get("/api/v1/members")).json()) as {
    id: string;
    name: string;
  }[];
  const id = (name: string) => members.find((member) => member.name === name)?.id ?? "";
  const [jo, sam, kit] = [id(E2E_ADMIN.name), id("Sam"), id("Kit")];
  const add = async (body: Record<string, unknown>) => {
    const response = await page.request.post("/api/v1/chores", {
      data: { rrule: "FREQ=DAILY", startsOn: "2032-02-01", ...body },
    });
    expect(response.status(), await response.text()).toBe(201);
    return ((await response.json()) as { id: string }).id;
  };
  const choreIds = [
    await add({ title: `Make your bed${SUFFIX}`, emoji: "🛏️", points: 2, assigneeIds: [kit] }),
    await add({
      title: `Brush teeth${SUFFIX}`,
      emoji: "🦷",
      points: 1,
      dueTimes: ["19:30"],
      assigneeIds: [kit],
    }),
    await add({
      title: `Unload the dishwasher${SUFFIX}`,
      emoji: "🍽️",
      points: 3,
      assigneeIds: [sam],
    }),
    await add({ title: `Water the plants${SUFFIX}`, emoji: "🪴", points: 1, assigneeIds: [jo] }),
    await add({
      title: `Feed the cats${SUFFIX}`,
      emoji: "🐈",
      points: 1,
      dueTimes: ["07:30", "18:00"],
    }),
  ];
  const routine = await page.request.post("/api/v1/routines", {
    data: {
      memberId: kit,
      name: `Morning${SUFFIX}`,
      windowStart: "06:30",
      windowEnd: "08:30",
      points: 3,
      steps: [
        { title: "Get dressed", emoji: "👕" },
        { title: "Eat breakfast", emoji: "🥣" },
        { title: "Brush teeth", emoji: "🦷" },
      ],
    },
  });
  expect(routine.status(), await routine.text()).toBe(201);
  return { choreIds, routineId: ((await routine.json()) as { id: string }).id };
}

/**
 * Runs axe on the page once its fonts have loaded and its short transitions have ended.
 *
 * @param page - The page, settled.
 * @param name - What it shows, naming each violation; a `display-` name is a wall display's.
 */
async function check(page: Page, name: string) {
  await page.evaluate("document.fonts.ready");
  // NOTE: a control that changes state fades to it: Next step enables cook mode's Previous, which takes 150 ms to go
  // from disabled's half opacity to full, and axe reading it midway saw faded text (#888). Waits only for what ends
  // within a second, since a slideshow's pan runs for seconds.
  await page.evaluate(`Promise.all(
    document
      .getAnimations()
      .filter((animation) => animation.playState === "running" && animation.effect?.getComputedTiming().endTime <= 1000)
      .map((animation) => animation.finished.catch(() => null)),
  ).then(() => true)`);
  const axe = new AxeBuilder({ page }).withTags([
    "wcag2a",
    "wcag2aa",
    "wcag21a",
    "wcag21aa",
    "wcag22aa",
  ]);
  // NOTE: the display turns pinch zoom off on purpose (DSP-5: a wall display is an appliance, and a pinch would leave
  // it zoomed for everyone); its text size is a per-display setting instead (DSP-2). Every other rule applies.
  if (name.startsWith("display-")) axe.disableRules(["meta-viewport"]);
  const results = await axe.analyze();
  expect(
    results.violations.flatMap((violation) =>
      violation.nodes.map(
        (node) => `${name}: ${violation.id} ${node.target.join(" ")}: ${node.failureSummary ?? ""}`,
      ),
    ),
  ).toEqual([]);
}

/**
 * The Today side panel (DSP-3) with a countdown in it, on one landscape size: turned on for the display through the
 * API, then off again, and the countdown deleted, so no other screen has them.
 *
 * @param browser - For an admin's API context.
 * @param page - The display's page, its clock frozen at {@link NOW}.
 * @param label - The size, for the check's name.
 */
async function checkTodayPanel(browser: Browser, page: Page, label: string) {
  const admin = await browser.newContext({ storageState: E2E_AUTH.admin });
  const devices = (await (await admin.request.get("/api/v1/devices")).json()) as {
    id: string;
    name: string;
    settings: Record<string, unknown>;
  }[];
  const device = devices.find((d) => d.name === `Accessibility ${label}`);
  if (device === undefined) throw new Error("The display is paired.");
  const setPanel = (todayPanel: boolean) =>
    admin.request.patch(`/api/v1/devices/${device.id}`, {
      data: { settings: { ...device.settings, todayPanel } },
    });
  // Twelve days after the frozen today.
  const created = await admin.request.post("/api/v1/countdowns", {
    data: { title: "Beach trip", emoji: "🏖️", target: { kind: "date", date: "2032-02-23" } },
  });
  const countdown = (await created.json()) as { id: string };
  await setPanel(true);
  try {
    for (const theme of THEMES) {
      await page.emulateMedia({ colorScheme: theme });
      await page.goto("/display/calendar?view=week");
      await expect(page.getByRole("complementary", { name: "Today" })).toContainText(
        "Beach trip in 12 days",
      );
      await check(page, `display-${label}-today-${theme}`);
    }
  } finally {
    await setPanel(false);
    await admin.request.delete(`/api/v1/countdowns/${countdown.id}`);
    await admin.close();
  }
}

/**
 * The colour themes (THM-4) on the 1920x1080 display's week, each set as the display's theme, then the household's
 * default again. The day-to-day screens stay in light and dark; these check each theme's contrast.
 *
 * @param browser - For an admin's API context.
 * @param page - The display's page, its clock frozen at {@link NOW}.
 * @param label - The size, for the display's name and the checks'.
 */
async function checkColourThemes(browser: Browser, page: Page, label: string) {
  const admin = await browser.newContext({ storageState: E2E_AUTH.admin });
  const devices = (await (await admin.request.get("/api/v1/devices")).json()) as {
    id: string;
    name: string;
    settings: Record<string, unknown>;
  }[];
  const device = devices.find((d) => d.name === `Accessibility ${label}`);
  if (device === undefined) throw new Error("The display is paired.");
  const setTheme = (theme: string) =>
    admin.request.patch(`/api/v1/devices/${device.id}`, {
      data: { settings: { ...device.settings, theme } },
    });
  try {
    for (const palette of PALETTE_NAMES) {
      expect((await setTheme(palette)).status()).toBe(200);
      await page.goto("/display/calendar?view=week");
      await expect(page.locator("html")).toHaveAttribute("data-palette", palette);
      await expect(page.getByRole("button", { name: /Half term/ }).first()).toBeVisible();
      await check(page, `display-${label}-week-${palette}`);
    }
  } finally {
    await setTheme("household");
    await admin.close();
  }
}

test.describe("SPEC 8.13: axe on every screen", () => {
  // Pairing, five views, two dialogs, and the PIN pad, twice per size, take a while.
  test.describe.configure({ timeout: 240_000 });

  let ids: string[] = [];
  let lists: SeededLists | undefined;
  let meals: SeededMeals | undefined;
  let chores: SeededChores | undefined;
  test.beforeAll(async ({ browser }) => {
    const context = await browser.newContext({ storageState: E2E_AUTH.admin });
    const page = await context.newPage();
    ids = await seed(page);
    lists = await seedLists(page);
    meals = await seedMeals(page);
    chores = await seedChores(page);
    await context.close();
  });
  test.afterAll(async ({ browser }) => {
    const context = await browser.newContext({ storageState: E2E_AUTH.admin });
    for (const id of ids) await context.request.delete(`/api/v1/events/${id}`);
    if (lists !== undefined) {
      for (const id of lists.itemIds) {
        await context.request.delete(`/api/v1/lists/${lists.groceryId}/items/${id}`);
      }
      await context.request.delete(`/api/v1/lists/${lists.listId}`);
    }
    for (const id of meals?.entryIds ?? []) {
      await context.request.delete(`/api/v1/meal-entries/${id}`);
    }
    for (const id of meals?.recipeIds ?? []) await context.request.delete(`/api/v1/recipes/${id}`);
    for (const id of chores?.choreIds ?? []) await context.request.delete(`/api/v1/chores/${id}`);
    if (chores !== undefined) await context.request.delete(`/api/v1/routines/${chores.routineId}`);
    await context.close();
  });

  for (const size of DISPLAY_SIZES) {
    const label = `${String(size.width)}x${String(size.height)}`;
    test(`the display at ${label}`, async ({ browser }) => {
      const context = await pairDisplay(browser, `Accessibility ${label}`, size);
      await serveWeather(context, WEATHER);
      const page = await context.newPage();
      await freezeClock(page, NOW);
      for (const theme of THEMES) {
        await page.emulateMedia({ colorScheme: theme });
        for (const view of VIEWS) {
          // The calendar's own address. The old one (`/display?view=`) shows Home first and then moves on, and Home's
          // agenda has Half term too, so axe could check Home, and a click could land during the move (#1282).
          await page.goto(`/display/calendar?view=${view}`);
          // Half term spans today, so every view has it once the events are in.
          await expect(page.getByRole("button", { name: /Half term/ }).first()).toBeVisible();
          await check(page, `display-${label}-${view}-${theme}`);
        }

        // The Lists tab (LST-1): the board in landscape, one list in portrait.
        await page.goto("/display/lists");
        await expect(page.getByRole("checkbox", { name: `Milk${SUFFIX}` })).toBeVisible();
        await check(page, `display-${label}-lists-${theme}`);

        // The To-dos tab (#389): every heading, from Overdue to No date, and Done.
        await page.goto("/display/todos");
        await expect(page.getByRole("checkbox", { name: `Mow the lawn${SUFFIX}` })).toBeVisible();
        await check(page, `display-${label}-todos-${theme}`);

        // Home (DASH-1): the household's cards, the photos card last, with none yet.
        await page.goto("/display");
        await expect(
          page.getByRole("region", { name: "Home" }).getByRole("region", { name: "Chores" }),
        ).toContainText("Kit");
        await expect(
          page.getByRole("region", { name: "Home" }).getByRole("region", { name: "Photos" }),
        ).toContainText("No photos yet");
        await check(page, `display-${label}-home-${theme}`);

        // The Chores tab (CHR-3, CHR-5): a column per member, Kit's routine on top, anyone's cats twice.
        await page.goto("/display/chores");
        await expect(page.getByRole("region", { name: `Morning${SUFFIX}` })).toBeVisible();
        await check(page, `display-${label}-chores-${theme}`);
        if (label === "1920x1080" || label === "1080x1920") {
          // Step mode (CHR-5) on its first step.
          await page
            .getByRole("region", { name: `Morning${SUFFIX}` })
            .getByRole("button", { name: "Start" })
            .click();
          await expect(page.getByRole("dialog", { name: `Kit's Morning${SUFFIX}` })).toContainText(
            "Get dressed",
          );
          await check(page, `display-${label}-routine-${theme}`);
          await page.keyboard.press("Escape");
        }

        // The Meals tab (#253): seven columns standing wide, a row per day standing tall.
        await page.goto("/display/meals");
        await expect(page.getByText(`Porridge${SUFFIX}`)).toBeVisible();
        await check(page, `display-${label}-meals-${theme}`);

        // The recipe box (#364), with its Add a recipe code; a recipe, its source a code, at the two common sizes.
        await page.goto("/display/meals/recipes");
        await expect(
          page.getByRole("link", { name: `Lemon roast chicken${SUFFIX}` }),
        ).toBeVisible();
        await check(page, `display-${label}-recipes-${theme}`);
        if (label === "1920x1080" || label === "1080x1920") {
          await page.getByRole("link", { name: `Lemon roast chicken${SUFFIX}` }).click();
          await expect(
            page.getByRole("heading", { name: `Lemon roast chicken${SUFFIX}` }),
          ).toBeVisible();
          await check(page, `display-${label}-recipe-${theme}`);

          // Cook mode (#255) on its second step: the checklist beside the steps standing wide, one ticked; the
          // steps alone standing tall. A clean tab, so both themes start on the first step.
          await page.evaluate("sessionStorage.clear()");
          await page.getByRole("button", { name: "Cook", exact: true }).click();
          const cook = page.getByRole("dialog", { name: `Lemon roast chicken${SUFFIX}` });
          await cook.getByRole("button", { name: "Next step" }).click();
          await expect(cook.getByText(/^Step 2 of /)).toBeVisible();
          if (label === "1920x1080") await cook.getByRole("checkbox").first().click();
          await check(page, `display-${label}-cook-${theme}`);
          await page.keyboard.press("Escape");
        }

        await page.goto("/display/calendar?view=week");
        await page
          .getByRole("button", { name: /Dentist/ })
          .first()
          .click();
        await expect(page.getByRole("dialog", { name: `Dentist${SUFFIX}` })).toBeVisible();
        await check(page, `display-${label}-detail-${theme}`);
        await page.keyboard.press("Escape");

        await page.getByRole("button", { name: "Add event" }).click();
        await expect(page.getByRole("dialog", { name: "New event" })).toBeVisible();
        await check(page, `display-${label}-editor-${theme}`);
        // The display's keyboard (LST-4), up once the title is tapped, in landscape and portrait.
        if (label === "1920x1080" || label === "1080x1920") {
          await page.getByRole("dialog", { name: "New event" }).getByLabel("Title").click();
          await expect(page.getByRole("group", { name: "Keyboard" })).toBeVisible();
          await check(page, `display-${label}-keyboard-${theme}`);
        }
        await page.keyboard.press("Escape");

        // The lock in the rail asks who is unlocking, then shows that person's PIN pad.
        await page.getByRole("button", { name: "Unlock with a PIN", exact: true }).click();
        await page
          .getByRole("dialog", { name: "Who's unlocking?" })
          .getByRole("button", { name: E2E_ADMIN.name })
          .click();
        await expect(page.getByRole("dialog", { name: `PIN for ${E2E_ADMIN.name}` })).toBeVisible();
        await check(page, `display-${label}-pin-${theme}`);
        await page.keyboard.press("Escape");
      }
      if (label === "1920x1080") {
        await checkTodayPanel(browser, page, label);
        await checkColourThemes(browser, page, label);
      }
      await context.close();
    });
  }

  // The sign-in page in the brand's look (#338), signed out: the desktop in both themes, and a phone.
  test("the sign-in page", async ({ browser }) => {
    const signedOut = {
      cookies: [],
      origins: [
        {
          origin: new URL(E2E_BASE_URL).origin,
          localStorage: [{ name: "lantern.insecure-context-acknowledged", value: "1" }],
        },
      ],
    };
    for (const [viewport, label, themes] of [
      [{ width: 1440, height: 900 }, "login", THEMES],
      [{ width: 390, height: 844 }, "phone-login", ["light"] as const],
    ] as const) {
      const context = await browser.newContext({
        baseURL: E2E_BASE_URL,
        storageState: signedOut,
        viewport,
      });
      const page = await context.newPage();
      for (const theme of themes) {
        await page.emulateMedia({ colorScheme: theme });
        await page.goto("/login");
        await expect(page.getByRole("heading", { name: "Welcome home", level: 1 })).toBeVisible();
        await check(page, `${label}-${theme}`);
      }
      await context.close();
    }
  });

  test("the phone", async ({ browser }) => {
    const context = await browser.newContext({
      storageState: E2E_AUTH.admin,
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
    });
    await serveWeather(context, WEATHER);
    // The admin's top bar warns once the real disk is 90% full, which no check may depend on.
    await serveStorage(context, STORAGE_OK);
    const page = await context.newPage();
    await freezeClock(page, NOW);
    for (const theme of THEMES) {
      await page.emulateMedia({ colorScheme: theme });
      for (const view of ["schedule", "week", "month"] as const) {
        await page.goto(`/app/calendar?view=${view}`);
        await expect(page.getByRole("button", { name: /Piano/ }).first()).toBeVisible();
        await check(page, `phone-${view}-${theme}`);
      }
      await page.getByRole("button", { name: /Piano/ }).first().click();
      await expect(page.getByRole("dialog", { name: `Piano${SUFFIX}` })).toBeVisible();
      await check(page, `phone-detail-${theme}`);
      await page.keyboard.press("Escape");

      // The sidebar, opened as a sheet from the top bar.
      await page.goto("/app");
      await page.getByRole("button", { name: "Toggle the sidebar" }).click();
      await expect(page.getByRole("navigation", { name: "Sections" })).toBeVisible();
      await check(page, `phone-sidebar-${theme}`);

      // The week of meals as a list of days.
      await page.goto("/app/meals");
      await expect(page.getByText(`Porridge${SUFFIX}`)).toBeVisible();
      await check(page, `phone-meals-${theme}`);

      // The recipe box on a phone (#249).
      await page.goto("/app/meals/recipes");
      await expect(page.getByRole("link", { name: `Lemon roast chicken${SUFFIX}` })).toBeVisible();
      await check(page, `phone-recipes-${theme}`);

      // Cook mode on a phone (#255): the first step, under the Steps | Ingredients switch.
      await page.getByRole("link", { name: `Lemon roast chicken${SUFFIX}` }).click();
      await page.evaluate("sessionStorage.clear()");
      await page.getByRole("button", { name: "Cook", exact: true }).click();
      await expect(
        page.getByRole("dialog", { name: `Lemon roast chicken${SUFFIX}` }).getByText(/^Step 1 of /),
      ).toBeVisible();
      await check(page, `phone-cook-${theme}`);
      await page.keyboard.press("Escape");

      // A new recipe's editor on a phone (#250).
      await page.goto("/app/meals/recipes/new");
      await expect(page.getByRole("heading", { name: "New recipe" })).toBeVisible();
      await check(page, `phone-recipe-editor-${theme}`);

      // One list on the phone, Grocery, with the quick-add button.
      await page.goto("/app/lists");
      await expect(page.getByRole("checkbox", { name: `Milk${SUFFIX}` })).toBeVisible();
      await check(page, `phone-lists-${theme}`);
      // Everyone's: a phone starts on the signed-in member's own (LST-8), and the seeded to-dos are mostly nobody's.
      await page.goto("/app/todos?member=everyone");
      await expect(page.getByRole("checkbox", { name: `Mow the lawn${SUFFIX}` })).toBeVisible();
      await check(page, `phone-todos-${theme}`);
      await page.goto("/app/more/settings");
      await expect(page.getByRole("link", { name: /Household/ })).toBeVisible();
      await check(page, `phone-settings-${theme}`);
      // Home and Chores (DASH-1, CHR-3) on a phone: one column of cards, and the columns side by side, scrolling.
      await page.goto("/app");
      await expect(page.getByRole("region", { name: "Chores" })).toContainText("Kit");
      await expect(page.getByRole("region", { name: "Photos" })).toContainText("No photos yet");
      await check(page, `phone-home-${theme}`);
      await page.goto("/app/chores");
      await expect(page.getByRole("region", { name: `Morning${SUFFIX}` })).toBeVisible();
      await check(page, `phone-chores-${theme}`);
    }
    await context.close();
  });

  test("the desktop app", async ({ browser }) => {
    const context = await browser.newContext({
      storageState: E2E_AUTH.admin,
      viewport: { width: 1440, height: 900 },
    });
    await serveWeather(context, WEATHER);
    // The admin's top bar warns once the real disk is 90% full, which no check may depend on.
    await serveStorage(context, STORAGE_OK);
    const page = await context.newPage();
    await freezeClock(page, NOW);
    // A member rule for the rules screen, matching none of the seeded events so no other screen changes.
    const members = (await (await page.request.get("/api/v1/members")).json()) as {
      id: string;
      name: string;
    }[];
    const kit = members.find((member) => member.name === "Kit");
    if (kit === undefined) throw new Error("Kit is a member.");
    const created = await page.request.post("/api/v1/member-rules", {
      data: { pattern: "trampoline", memberIds: [kit.id] },
    });
    expect(created.status(), await created.text()).toBe(201);
    const rule = (await created.json()) as { id: string };
    for (const theme of THEMES) {
      await page.emulateMedia({ colorScheme: theme });
      for (const view of VIEWS) {
        await page.goto(`/app/calendar?view=${view}`);
        await expect(page.getByRole("button", { name: /Half term/ }).first()).toBeVisible();
        await check(page, `app-${view}-${theme}`);
      }

      await page.goto("/app/calendar?view=week");
      await page
        .getByRole("button", { name: /Dentist/ })
        .first()
        .click();
      await expect(page.getByRole("dialog", { name: `Dentist${SUFFIX}` })).toBeVisible();
      await check(page, `app-detail-${theme}`);
      await page.keyboard.press("Escape");

      await page.getByRole("button", { name: "Add event" }).click();
      await expect(page.getByRole("dialog", { name: "New event" })).toBeVisible();
      await check(page, `app-editor-${theme}`);
      await page.keyboard.press("Escape");

      // The displays the tests above paired.
      await page.goto("/app/displays");
      await expect(page.getByRole("list", { name: "Displays" })).toBeVisible();
      await check(page, `app-displays-${theme}`);

      await page.goto("/app/meals");
      await expect(page.getByText(`Lemon roast chicken${SUFFIX}`)).toBeVisible();
      await check(page, `app-meals-${theme}`);
      // Adding the week to groceries (#254): the preview, the curry's lines new and the chicken's salt unticked.
      await page.getByRole("button", { name: "Add week to groceries" }).click();
      await expect(page.getByRole("dialog", { name: "Add this week to groceries" })).toBeVisible();
      await expect(page.getByRole("list", { name: "Ingredients to add" })).toBeVisible();
      await check(page, `app-grocery-dialog-${theme}`);
      await page.keyboard.press("Escape");

      // The editor on Monday's dinner: its recipe chosen, and Kit.
      await page.getByRole("button", { name: new RegExp(`Lemon roast chicken${SUFFIX}`) }).click();
      await expect(page.getByRole("dialog", { name: "Edit meal" })).toBeVisible();
      await check(page, `app-meal-editor-${theme}`);
      await page.keyboard.press("Escape");
      await expect(page.getByRole("dialog")).toHaveCount(0);

      // The recipe box, and a recipe (#249).
      await page.goto("/app/meals/recipes");
      await expect(page.getByRole("link", { name: `Lemon roast chicken${SUFFIX}` })).toBeVisible();
      await check(page, `app-recipes-${theme}`);
      await page.goto(`/app/meals/recipes/${meals?.recipeIds[0] ?? ""}`);
      await expect(
        page.getByRole("heading", { name: `Lemon roast chicken${SUFFIX}` }),
      ).toBeVisible();
      await check(page, `app-recipe-detail-${theme}`);
      // The imported chicken in the editor (#250): its lines, their preview, and its method's two sections.
      await page.goto(`/app/meals/recipes/${meals?.recipeIds[0] ?? ""}/edit`);
      await expect(page.getByLabel("Method", { exact: true })).toHaveValue(/Prepare the chicken:/);
      await check(page, `app-recipe-editor-${theme}`);
      // Add recipe with import on: the link page (#251).
      const was = await setRecipeImport(page.request, true);
      try {
        await page.goto("/app/meals/recipes/new");
        await expect(page.getByRole("heading", { name: "Add a recipe" })).toBeVisible();
        await check(page, `app-recipe-new-${theme}`);
      } finally {
        await setRecipeImport(page.request, was);
      }
      // The Meal slots page (#360).
      await page.goto("/app/meals/slots");
      await expect(page.getByRole("heading", { name: "Meal slots" })).toBeVisible();
      await check(page, `app-meals-slots-${theme}`);

      await page.goto("/app/lists");
      await expect(page.getByRole("checkbox", { name: `Milk${SUFFIX}` })).toBeVisible();
      await check(page, `app-lists-${theme}`);
      await page.goto("/app/todos");
      await expect(page.getByRole("checkbox", { name: `Mow the lawn${SUFFIX}` })).toBeVisible();
      await check(page, `app-todos-${theme}`);
      await page.goto("/app/lists");

      await page.getByRole("button", { name: "New list" }).click();
      await expect(page.getByRole("dialog", { name: "New list" })).toBeVisible();
      await check(page, `app-list-editor-${theme}`);
      await page.keyboard.press("Escape");

      await page.goto("/app/lists/products");
      // The Grocery list's milk files its product under Dairy and eggs, whatever it is called.
      await expect(page.getByRole("heading", { name: "Dairy and eggs" })).toBeVisible();
      await check(page, `app-products-${theme}`);

      await page.goto("/app/more/settings/family");
      await expect(page.getByRole("navigation", { name: "Family" })).toBeVisible();
      await check(page, `app-family-${theme}`);

      await page.goto("/app/more/settings/rules");
      await expect(page.getByRole("link", { name: /trampoline/ })).toBeVisible();
      await check(page, `app-rules-${theme}`);

      // A new rule as it's typed: the preview lists the seeded event it would match.
      await page.getByRole("button", { name: "Add a rule" }).click();
      await page.getByLabel("Words in the title").fill("piano");
      await page
        .getByRole("group", { name: "Who it's for" })
        .getByRole("button", { name: "Kit" })
        .click();
      await expect(
        page.getByRole("list", { name: "In the next 30 days" }).getByText(`Piano${SUFFIX}`),
      ).toBeVisible();
      await check(page, `app-rule-editor-${theme}`);

      // Settings → Inbox (EML-1, EML-4) with no mailbox: the empty form and the empty log.
      await page.keyboard.press("Escape");
      await page.goto("/app/more/settings/inbox");
      await expect(page.getByText("No messages yet.")).toBeVisible();
      await check(page, `app-inbox-${theme}`);

      // Settings → Linked households (LNK-2) with no links: the invitation and the code field.
      await page.goto("/app/more/settings/links");
      await expect(page.getByText("No linked households yet.")).toBeVisible();
      await check(page, `app-links-${theme}`);

      // Home (DASH-1), Chores (CHR-3), and the chore editor (CHR-1).
      await page.goto("/app");
      await expect(page.getByRole("region", { name: "Chores" })).toContainText("Kit");
      await expect(page.getByRole("region", { name: "Photos" })).toContainText("No photos yet");
      await check(page, `app-home-${theme}`);
      await page.goto("/app/chores");
      await expect(page.getByRole("region", { name: `Morning${SUFFIX}` })).toBeVisible();
      await check(page, `app-chores-${theme}`);
      await page.getByRole("button", { name: "Add chore" }).click();
      await expect(page.getByRole("dialog", { name: "New chore" })).toBeVisible();
      await check(page, `app-chore-editor-${theme}`);
      await page.keyboard.press("Escape");
    }
    await page.request.delete(`/api/v1/member-rules/${rule.id}`);
    await context.close();
  });
});
