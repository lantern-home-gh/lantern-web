// guide-screens.mjs: drives Chromium through Lantern's demo household and saves the guides' pictures as WebP, beside
// the guides that show them (docs/guide/<section>/images/).

// Run by scripts/guide-screens.sh in Playwright's image, sharing the local stack's web container's network, so the app
// is at http://localhost:3000. DEMO_EMAIL and DEMO_PASSWORD are the demo admin's login, and APP_ORIGIN the stack's base
// URL, on its host port. Every picture is in the light scheme with reduced motion, so each is a still frame.

/* global document, window -- the functions handed to Playwright run in the page, where the browser defines them */

import { mkdir, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname } from "node:path";
import { chromium, request } from "@playwright/test";

// NOTE: sharp isn't installed at the workspace's root, only in the packages that make photos' renditions, so it is
// loaded from the web app's dependencies.
const sharp = createRequire(new URL("../apps/web/package.json", import.meta.url))("sharp");

const BASE = "http://localhost:3000";
const GUIDE = "docs/guide";

/**
 * The origin the API's writes are sent from: Better Auth trusts only the stack's base URL, which names the host port,
 * while the browser reaches the app on the container's own.
 */
const ORIGIN = process.env.APP_ORIGIN || BASE;

/** The app on a desktop: each picture's file under docs/guide/, without its extension, and the screen's path. */
const DESKTOP = [
  ["use/images/home", "/app"],
  ["use/images/calendar", "/app/calendar?view=week"],
  ["use/images/chores", "/app/chores"],
  ["use/images/rewards", "/app/chores/rewards"],
  ["use/images/todos", "/app/todos"],
  ["use/images/lists", "/app/lists"],
  ["use/images/products", "/app/lists/products"],
  ["use/images/meals", "/app/meals"],
  ["use/images/recipes", "/app/meals/recipes"],
  ["use/images/photos", "/app/photos"],
  ["use/images/budget", "/app/budget"],
  ["use/images/settings", "/app/more/settings/household"],
  ["use/images/own-settings", "/app/more"],
  ["start/images/family", "/app/more/settings/family"],
  ["start/images/displays", "/app/displays"],
];

/** The app on a phone. */
const PHONE = [["start/images/phone", "/app"]];

/**
 * A desktop's size, as lantern-site's screenshots take it, at twice its pixels so the text stays sharp when the page
 * scales it down. NOTE: at 1280 wide, Chores and Rewards cut off their fourth member's column and the week of meals
 * cut off its meals' names.
 */
const DESKTOP_SIZE = { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 };

/** A phone's, at twice its pixels. */
const PHONE_SIZE = {
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 2,
  isMobile: true,
  hasTouch: true,
};

/** A wall display's, at the screen's own pixels. */
const DISPLAY_VIEWPORT = { width: 1920, height: 1080 };

/** Left out of every picture: the local stack's environment banner and Next.js's development overlay. */
const HIDDEN = `[role="note"][data-environment], nextjs-portal { display: none !important; }`;

/** Words that mean a screen failed to load, so its picture would be of an error. */
const FAILED = /Application error|This page could not be found|couldn't be loaded/;

/**
 * Runs in each page before Lantern does.
 *
 * NOTE: headless Chromium in Docker crashes on the Lists screen when voice entry asks the Web Speech API whether it
 * can listen (#1037). Without the API, voice entry stays hidden, as on a browser that lacks it.
 */
function withoutSpeech() {
  delete window.SpeechRecognition;
  delete window.webkitSpeechRecognition;
}

/**
 * Signs the demo admin in once, for every context to share: Better Auth allows few sign-ins in a row. Then finishes
 * their first run, so the welcome and Home's Getting started card stay out of the pictures.
 *
 * @returns The signed-in storage state.
 * @throws Error when the sign-in or finishing the first run is refused.
 *
 * Side effects: a sign-in on the local stack, and the demo admin's onboarding stage set to done.
 */
async function signIn() {
  const context = await request.newContext({ baseURL: BASE });
  const response = await context.post("/api/auth/sign-in/email", {
    data: { email: process.env.DEMO_EMAIL, password: process.env.DEMO_PASSWORD },
    headers: { origin: ORIGIN },
  });
  if (!response.ok()) throw new Error(`The sign-in failed: ${String(response.status())}`);
  const finished = await context.put("/api/v1/me/onboarding", {
    data: { stage: "done" },
    headers: { origin: ORIGIN },
  });
  if (!finished.ok()) throw new Error(`The first run wasn't finished: ${await finished.text()}`);
  const state = await context.storageState();
  await context.dispose();
  return state;
}

/**
 * Pairs a browser context as a display, the way /display and Displays do between them.
 *
 * @param browser - The browser.
 * @param state - The admin's storage state, to approve the code.
 * @param name - The display's name.
 * @returns The paired context.
 * @throws Error when a step is refused.
 *
 * Side effects: a pairing code and a display on the local stack.
 */
async function pairDisplay(browser, state, name) {
  const context = await browser.newContext({
    baseURL: BASE,
    viewport: DISPLAY_VIEWPORT,
    reducedMotion: "reduce",
    colorScheme: "light",
  });
  await context.addInitScript(withoutSpeech);
  const nonce = `guide-${Math.random().toString(36).slice(2)}-`.padEnd(40, "0");
  const created = await context.request.post("/api/v1/devices/pairing-codes", {
    data: { nonce, viewportWidth: DISPLAY_VIEWPORT.width },
  });
  if (created.status() !== 201) throw new Error(`No pairing code: ${await created.text()}`);
  const { code } = await created.json();
  const admin = await request.newContext({ baseURL: BASE, storageState: state });
  const approved = await admin.post(`/api/v1/devices/pairing-codes/${code}/approve`, {
    data: { name },
    headers: { origin: ORIGIN },
  });
  if (approved.status() !== 201)
    throw new Error(`The code wasn't approved: ${await approved.text()}`);
  await admin.dispose();
  // The approving poll sets the device cookie in this context's jar.
  const polled = await context.request.get(`/api/v1/devices/pairing-codes/${code}`, {
    headers: { "X-Pairing-Nonce": nonce },
  });
  if ((await polled.json()).status !== "approved") throw new Error(`${name} wasn't paired.`);
  return context;
}

/**
 * Opens a screen, lets its data and pictures arrive, and saves it as WebP.
 *
 * @param page - The page to use.
 * @param path - The screen's path.
 * @param file - The picture's file under docs/guide/, without its extension.
 * @param least - How many characters of text mean the screen has drawn its content.
 * @throws Error when the screen shows an error.
 *
 * Side effects: writes `docs/guide/<file>.webp`.
 */
async function shot(page, path, file, least = 120) {
  // The development server builds each route the first time it's asked for, which can take a while.
  await page.goto(path, { waitUntil: "load", timeout: 120_000 });
  await page.addStyleTag({ content: HIDDEN });
  await page.waitForFunction((count) => document.body.innerText.trim().length > count, least, {
    timeout: 60_000,
  });
  // NOTE: the change stream keeps a request open, so the network never goes idle; a pause lets the screen's reads
  // settle instead, then "Loading…" must be gone, then the reads that follow the first ones get a pause too.
  await page.waitForTimeout(3000);
  await page.waitForFunction(() => !/Loading[^\n]*…/.test(document.body.innerText), null, {
    timeout: 60_000,
  });
  await page.waitForTimeout(3000);
  await page.evaluate(() =>
    Promise.all(
      [...document.images]
        .filter((image) => !image.complete)
        .map(
          (image) =>
            new Promise((done) => {
              image.addEventListener("load", done);
              image.addEventListener("error", done);
            }),
        ),
    ),
  );
  const text = await page.locator("body").innerText();
  if (FAILED.test(text)) throw new Error(`${path} shows an error: ${text.slice(0, 200)}`);
  const png = await page.screenshot({ type: "png" });
  const out = `${GUIDE}/${file}.webp`;
  await mkdir(dirname(out), { recursive: true });
  await writeFile(out, await sharp(png).webp({ quality: 80 }).toBuffer());
  console.log(`saved ${out}`);
}

/**
 * Opens a context's first screen once without saving it: the development server builds the app's shared code on the
 * first visit, and the first picture of a fresh stack came out with Home's cards still loading.
 *
 * @param page - The page to use.
 * @param path - The screen's path.
 */
async function warmUp(page, path) {
  await page.goto(path, { waitUntil: "load", timeout: 120_000 });
  await page.waitForFunction(() => document.body.innerText.trim().length > 120, null, {
    timeout: 60_000,
  });
  await page.waitForTimeout(5000);
}

const browser = await chromium.launch();
try {
  const state = await signIn();

  // A screen not paired yet shows its pairing code, which Put Lantern on the wall asks for; the code is a new one each
  // time, and the page holds only a little text.
  const unpaired = await browser.newContext({
    baseURL: BASE,
    viewport: DISPLAY_VIEWPORT,
    reducedMotion: "reduce",
    colorScheme: "light",
  });
  await unpaired.addInitScript(withoutSpeech);
  await shot(await unpaired.newPage(), "/display", "start/images/pairing", 20);
  await unpaired.close();

  // A paired display, before the app's pictures, so Displays lists it.
  const display = await pairDisplay(browser, state, "Kitchen");
  const displayPage = await display.newPage();
  await warmUp(displayPage, "/display");
  await shot(displayPage, "/display", "use/images/display");
  await display.close();

  for (const [size, shots] of [
    [DESKTOP_SIZE, DESKTOP],
    [PHONE_SIZE, PHONE],
  ]) {
    const context = await browser.newContext({
      ...size,
      baseURL: BASE,
      storageState: state,
      reducedMotion: "reduce",
      colorScheme: "light",
    });
    await context.addInitScript(withoutSpeech);
    const page = await context.newPage();
    await warmUp(page, "/app");
    for (const [file, path] of shots) await shot(page, path, file);
    await context.close();
  }
} finally {
  await browser.close();
}
