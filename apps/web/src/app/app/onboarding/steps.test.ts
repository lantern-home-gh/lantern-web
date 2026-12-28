// steps.test.ts: the onboarding's rules in the app: the card's rows and ticks, and when and in whose words the welcome
// opens.

// The rows worded, placed, and fit for the person's role; the phone dialog's note for a computer's own address; which
// answers toast a tick; when the welcome opens by itself; and the words each role's welcome gets.

import { FIRST_STEP_IDS } from "@app/shared";
import { describe, expect, it } from "vitest";
import en from "../../../../messages/en.json";
import {
  isLoopbackHost,
  shouldOpenWelcome,
  stepRows,
  tickedSteps,
  welcomeKeys,
  type TickBaseline,
  type WelcomeGates,
} from "./steps";

/** The steps' words, as en.json has them. */
const copy: Readonly<Record<string, Readonly<Record<string, string>> | undefined>> =
  en.app.onboarding.steps;

/**
 * The words for a key under `app.onboarding.steps`.
 *
 * @param key - Such as `event.title`.
 * @returns The message, or undefined when en.json lacks it.
 */
function wordsFor(key: string): string | undefined {
  const [id = "", field = ""] = key.split(".");
  return copy[id]?.[field];
}

const OPTIONS = { pointsOn: true, mobile: false };

describe("stepRows", () => {
  it("SET-7: words every step the server can answer, with an icon and a screen to open", () => {
    for (const pointsOn of [true, false]) {
      for (const mobile of [true, false]) {
        const rows = stepRows(
          FIRST_STEP_IDS.map((id) => ({ id, done: false })),
          { pointsOn, mobile },
        );
        expect(rows.map((row) => row.id)).toEqual([...FIRST_STEP_IDS]);
        for (const row of rows) {
          expect(wordsFor(row.title), row.title).toMatch(/\S/);
          expect(wordsFor(row.description), row.description).toMatch(/\S/);
          expect(row.icon, row.id).toBeDefined();
          if (row.href !== null) expect(row.href, row.id).toMatch(/^\/app(\/|$)/);
        }
      }
    }
  });

  it("SET-7: opens each step's own screen, the adds with their editors", () => {
    const hrefs = Object.fromEntries(
      stepRows(
        FIRST_STEP_IDS.map((id) => ({ id, done: false })),
        { pointsOn: true, mobile: true },
      ).map((row) => [row.id, row.href]),
    );
    expect(hrefs).toEqual({
      event: "/app/calendar?add=1",
      calendars: "/app/more/settings/calendars",
      family: "/app/more/settings/family",
      chore: "/app/chores?add=1",
      display: "/app/displays",
      phone: "/app/more/notifications",
      password: "/app/more/password",
      feed: "/app/feeds/new",
      buddy: "/app/more",
      "chore-done": "/app/chores",
      goal: "/app/chores/rewards",
    });
  });

  // From a computer, the phone step needs a code to scan; on the phone itself, notifications to turn on there.
  it("SET-7: the phone row is a link to Notifications on a phone and opens the dialog from md up", () => {
    const [phone] = stepRows([{ id: "phone", done: false }], { pointsOn: true, mobile: true });
    const [computer] = stepRows([{ id: "phone", done: false }], { pointsOn: true, mobile: false });
    expect(phone?.href).toBe("/app/more/notifications");
    expect(computer?.href).toBeNull();
    // Only the phone step ever opens the dialog.
    const others = stepRows(
      FIRST_STEP_IDS.filter((id) => id !== "phone").map((id) => ({ id, done: false })),
      { pointsOn: true, mobile: false },
    );
    expect(others.filter((row) => row.href === null)).toEqual([]);
  });

  it("SET-7: keeps the server's order and each step's state", () => {
    const rows = stepRows(
      [
        { id: "password", done: true },
        { id: "phone", done: false },
        { id: "feed", done: true },
      ],
      OPTIONS,
    );
    expect(rows.map(({ id, done }) => ({ id, done }))).toEqual([
      { id: "password", done: true },
      { id: "phone", done: false },
      { id: "feed", done: true },
    ]);
  });

  // MEM-1: children can't add events, chores, or meals, so none of their steps may open an editor for one.
  it("SET-7: never offers a child an event, chore, or meal add", () => {
    for (const pointsOn of [true, false]) {
      for (const mobile of [true, false]) {
        const rows = stepRows(
          [
            { id: "buddy", done: false },
            { id: "chore-done", done: false },
            { id: "goal", done: false },
          ],
          { pointsOn, mobile },
        );
        expect(rows).toHaveLength(3);
        for (const row of rows) {
          expect(row.href, row.id).toMatch(/^\/app/);
          expect(row.href, row.id).not.toContain("add=1");
          expect(row.href, row.id).not.toMatch(/^\/app\/(calendar|meals)/);
        }
      }
    }
  });

  it("SET-7: words a child's chore without stars while points are off", () => {
    const [on] = stepRows([{ id: "chore-done", done: false }], { pointsOn: true, mobile: false });
    const [off] = stepRows([{ id: "chore-done", done: false }], { pointsOn: false, mobile: false });
    expect(on?.description).toBe("chore-done.description");
    expect(off?.description).toBe("chore-done.descriptionNoPoints");
    expect(wordsFor("chore-done.description")).toContain("stars");
    expect(wordsFor("chore-done.descriptionNoPoints")).not.toContain("stars");
  });

  // A newer server's step can't show as a blank row in an older bundle (the phone app's, say).
  it("SET-7: drops ids it doesn't know", () => {
    const rows = stepRows(
      [
        { id: "budget", done: false },
        { id: "event", done: true },
        { id: "", done: false },
      ],
      OPTIONS,
    );
    expect(rows.map((row) => row.id)).toEqual(["event"]);
  });
});

describe("isLoopbackHost", () => {
  it("SET-7: is true for the computer's own names, which a phone can't open", () => {
    for (const host of ["localhost", "LOCALHOST", "127.0.0.1", "[::1]"]) {
      expect(isLoopbackHost(host), host).toBe(true);
    }
  });

  it("SET-7: is false for an address the family's devices can reach", () => {
    for (const host of [
      "lantern.example",
      "192.168.1.20",
      "[fd00::1]",
      "localhost.example",
      "lantern.local",
    ]) {
      expect(isLoopbackHost(host), host).toBe(false);
    }
  });
});

describe("tickedSteps", () => {
  const before = [
    { id: "password", done: true },
    { id: "phone", done: false },
    { id: "feed", done: false },
  ];

  // The offline cache restores the last page's answer: what's done since wasn't just done, so it never toasts.
  it("SET-7: a restored answer neither toasts nor sets the baseline", () => {
    expect(tickedSteps(null, before, false)).toEqual({ baseline: null, ticked: [] });
    const baseline: TickBaseline = new Map([["feed", false]]);
    const restored = tickedSteps(baseline, [{ id: "feed", done: true }], false);
    expect(restored.ticked).toEqual([]);
    expect(restored.baseline).toBe(baseline);
  });

  // The cache said the feed was to do, but it was made on another device before this page loaded.
  it("SET-7: the first answer fetched sets the baseline silently, over a restored one", () => {
    const restored = tickedSteps(null, before, false);
    const fetched = tickedSteps(
      restored.baseline,
      [
        { id: "password", done: true },
        { id: "phone", done: false },
        { id: "feed", done: true },
      ],
      true,
    );
    expect(fetched.ticked).toEqual([]);
    expect(fetched.baseline).toEqual(
      new Map([
        ["password", true],
        ["phone", false],
        ["feed", true],
      ]),
    );
  });

  it("SET-7: a step newly done since the last answer fetched toasts once", () => {
    const first = tickedSteps(null, before, true);
    const after = [
      { id: "password", done: true },
      { id: "phone", done: true },
      { id: "feed", done: false },
    ];
    const second = tickedSteps(first.baseline, after, true);
    expect(second.ticked).toEqual(["phone"]);
    // The same answer again, as Home mounting again or Strict Mode's second run reads it, toasts nothing more.
    expect(tickedSteps(second.baseline, after, true).ticked).toEqual([]);
  });

  it("SET-7: toasts several steps in the server's order, and a step again once undone and redone", () => {
    const first = tickedSteps(null, before, true);
    const both = tickedSteps(
      first.baseline,
      [
        { id: "password", done: true },
        { id: "phone", done: true },
        { id: "feed", done: true },
      ],
      true,
    );
    expect(both.ticked).toEqual(["phone", "feed"]);
    // An admin's reset unticks the password, and choosing one again ticks it again.
    const reset = tickedSteps(
      both.baseline,
      [
        { id: "password", done: false },
        { id: "phone", done: true },
        { id: "feed", done: true },
      ],
      true,
    );
    expect(reset.ticked).toEqual([]);
    const chosen = tickedSteps(
      reset.baseline,
      [
        { id: "password", done: true },
        { id: "phone", done: true },
        { id: "feed", done: true },
      ],
      true,
    );
    expect(chosen.ticked).toEqual(["password"]);
  });

  // A child's goal step shows once a reward is for them; already done then isn't a tick.
  it("SET-7: a step the baseline hasn't seen joins it without a toast", () => {
    const first = tickedSteps(null, [{ id: "buddy", done: false }], true);
    const shown = tickedSteps(
      first.baseline,
      [
        { id: "buddy", done: false },
        { id: "goal", done: true },
      ],
      true,
    );
    expect(shown.ticked).toEqual([]);
    expect(shown.baseline?.get("goal")).toBe(true);
  });
});

/** Every gate open: a fresh admin, on Home, with `/me` from the server and no HTTPS notice. */
const OPEN: WelcomeGates = {
  stage: "welcome",
  confirmed: true,
  role: "admin",
  insecureNoticeOpen: false,
  route: { tab: "home", view: [] },
};

describe("shouldOpenWelcome", () => {
  it("SET-6: opens on Home for a member at the welcome, once `/me` is fresh and the HTTPS notice is closed", () => {
    expect(shouldOpenWelcome(OPEN)).toBe(true);
    for (const role of ["adult", "child"] as const) {
      expect(shouldOpenWelcome({ ...OPEN, role }), role).toBe(true);
    }
  });

  // A `/me` from an older server or an older offline cache has no stage, and a later stage means it was seen.
  it("SET-6: opens only at the welcome stage", () => {
    for (const stage of ["checklist", "done", null] as const) {
      expect(shouldOpenWelcome({ ...OPEN, stage }), String(stage)).toBe(false);
    }
  });

  // A stale offline cache mustn't open it after the person finished on another device, nor offline at all.
  it("SET-6: waits for `/me` from the server during this page load", () => {
    expect(shouldOpenWelcome({ ...OPEN, confirmed: false })).toBe(false);
  });

  it("SET-6: never opens for a login without a member", () => {
    expect(shouldOpenWelcome({ ...OPEN, role: null })).toBe(false);
  });

  // Two modals never stack, and while the page hydrates the notice is still to be decided.
  it("SET-5, SET-6: waits while the HTTPS notice is open", () => {
    expect(shouldOpenWelcome({ ...OPEN, insecureNoticeOpen: true })).toBe(false);
  });

  // A deep link from a notification, a share, or a bookmark is never interrupted.
  it("SET-6: opens only on the home screen with no view", () => {
    expect(shouldOpenWelcome({ ...OPEN, route: { tab: "calendar", view: [] } })).toBe(false);
    expect(shouldOpenWelcome({ ...OPEN, route: { tab: "more", view: [] } })).toBe(false);
    expect(shouldOpenWelcome({ ...OPEN, route: { tab: "home", view: ["anything"] } })).toBe(false);
    expect(shouldOpenWelcome({ ...OPEN, route: { tab: "photos", view: [] } })).toBe(false);
  });

  // APP-5: the contributor's app is Photos alone, so Photos is their home screen.
  it("APP-5, SET-6: opens on Photos for the contributor, and nowhere else", () => {
    const contributor = { ...OPEN, role: "contributor" } as const;
    expect(shouldOpenWelcome({ ...contributor, route: { tab: "photos", view: [] } })).toBe(true);
    expect(shouldOpenWelcome({ ...contributor, route: { tab: "home", view: [] } })).toBe(false);
    expect(shouldOpenWelcome({ ...contributor, route: { tab: "photos", view: ["links"] } })).toBe(
      false,
    );
    expect(shouldOpenWelcome({ ...contributor, route: { tab: "more", view: [] } })).toBe(false);
  });
});

/** The welcome's words, as en.json has them. */
const welcomeCopy: unknown = en.app.onboarding.welcome;

/**
 * The words for a key under `app.onboarding.welcome`.
 *
 * @param key - Such as `body.admin`.
 * @returns The message, or undefined when en.json lacks it.
 */
function welcomeWords(key: string): string | undefined {
  let found: unknown = welcomeCopy;
  for (const part of key.split(".")) {
    found =
      typeof found === "object" && found !== null
        ? (found as Record<string, unknown>)[part]
        : undefined;
  }
  return typeof found === "string" ? found : undefined;
}

describe("welcomeKeys", () => {
  it("SET-6: words every role's welcome, on a phone and wider, with points on and off", () => {
    for (const role of ["admin", "adult", "child", "contributor"] as const) {
      for (const pointsOn of [true, false]) {
        for (const mobile of [true, false]) {
          const keys = welcomeKeys(role, { pointsOn, mobile });
          for (const key of [keys.title, keys.body, keys.where, keys.next, keys.primary]) {
            if (key !== null) expect(welcomeWords(key), `${role} ${key}`).toMatch(/\S/);
          }
        }
      }
    }
  });

  it("SET-6: gives the contributor one button and no first steps", () => {
    const keys = welcomeKeys("contributor", { pointsOn: true, mobile: true });
    expect(keys).toMatchObject({
      title: "titleContributor",
      where: "where.contributor",
      next: null,
      primary: "photos",
      skip: false,
    });
    for (const role of ["admin", "adult", "child"] as const) {
      expect(welcomeKeys(role, { pointsOn: true, mobile: false }).skip, role).toBe(true);
    }
  });

  it("SET-6: says where everything is for the screen it's on", () => {
    expect(welcomeKeys("adult", { pointsOn: true, mobile: true }).where).toBe("where.phone");
    expect(welcomeKeys("adult", { pointsOn: true, mobile: false }).where).toBe("where.desktop");
  });

  // RWD-8: with points off, chores earn no stars, so a child's welcome mustn't promise any.
  it("SET-6: promises a child stars only while points are on", () => {
    const on = welcomeKeys("child", { pointsOn: true, mobile: false });
    const off = welcomeKeys("child", { pointsOn: false, mobile: false });
    expect(welcomeWords(on.body)).toContain("stars");
    expect(welcomeWords(off.body)).not.toContain("stars");
    expect(on).toMatchObject({ title: "titleChild", primary: "startChild", next: "next.child" });
  });

  it("SET-6: gives the admin and an adult their own body and next line", () => {
    expect(welcomeKeys("admin", { pointsOn: true, mobile: false })).toMatchObject({
      title: "title",
      body: "body.admin",
      next: "next.admin",
      primary: "start",
    });
    expect(welcomeKeys("adult", { pointsOn: true, mobile: false })).toMatchObject({
      title: "title",
      body: "body.adult",
      next: "next.adult",
      primary: "start",
    });
  });
});

describe("welcomeKeys in the demo", () => {
  // The demo's visitor is its admin, but is greeted as a visitor whose household isn't real (SITE-6).
  it("SET-6: gives the demo's words whatever the role", () => {
    expect(welcomeKeys("admin", { pointsOn: true, mobile: false, demo: true })).toEqual({
      title: "titleDemo",
      body: "body.demo",
      where: "where.desktop",
      next: "next.demo",
      primary: "start",
      skip: true,
    });
  });
});
