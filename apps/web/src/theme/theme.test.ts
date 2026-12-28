// theme.test.ts: the theme functions and the inline script agree on what `data-theme` and `data-palette` become.

// They agree for every mode, colour theme, and the seasonal choice in either hemisphere, and for the OS preference; the
// script keeps following the OS while the mode is auto; and the pickers hear every choice, this tab's and others'.

import { runInNewContext } from "node:vm";
import { Temporal, seasonOf } from "@app/shared";
import { afterEach, describe, expect, it } from "vitest";
import {
  THEME_SCRIPT,
  THEME_STORAGE_KEY,
  applyTheme,
  readThemeMode,
  resolveTheme,
  setThemeMode,
  subscribeThemeMode,
} from "./theme";

/**
 * A stand-in for the browser: localStorage, matchMedia, documentElement, and window's events, with the listeners the
 * script adds.
 *
 * @param prefersDark - What `prefers-color-scheme: dark` matches.
 * @param stored - What localStorage holds under the theme key, if anything.
 * @returns The fake globals, the resolved theme so far, and a way to change the OS preference.
 */
function fakeBrowser(prefersDark: boolean, stored?: string) {
  const storage = new Map<string, string>();
  if (stored !== undefined) storage.set(THEME_STORAGE_KEY, stored);
  const listeners: ((event: { matches: boolean }) => void)[] = [];
  const media = {
    matches: prefersDark,
    addEventListener: (_type: string, listener: (event: { matches: boolean }) => void) => {
      listeners.push(listener);
    },
  };
  const attributes = new Map<string, string>();
  const win = Object.assign(new EventTarget(), {
    localStorage: {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
      removeItem: (key: string) => storage.delete(key),
    },
    matchMedia: () => media,
  });
  const doc = {
    documentElement: {
      setAttribute: (name: string, value: string) => attributes.set(name, value),
      getAttribute: (name: string) => attributes.get(name) ?? null,
      removeAttribute: (name: string) => attributes.delete(name),
    },
  };
  return {
    win,
    doc,
    media,
    theme: () => attributes.get("data-theme"),
    palette: () => attributes.get("data-palette"),
    setDefault: (theme: string) => attributes.set("data-theme-default", theme),
    setSouthern: () => attributes.set("data-hemisphere", "south"),
    osChangesTo: (dark: boolean) => {
      media.matches = dark;
      for (const listener of listeners) listener({ matches: dark });
    },
  };
}

const globals = globalThis as { window?: unknown; document?: unknown };

/**
 * Runs the inline script against a fake browser, as a browser would before any module loads.
 *
 * @param browser - The fake.
 */
function runScript(browser: ReturnType<typeof fakeBrowser>): void {
  runInNewContext(THEME_SCRIPT, {
    window: browser.win,
    document: browser.doc,
    localStorage: browser.win.localStorage,
  });
}

afterEach(() => {
  delete globals.window;
  delete globals.document;
});

describe("resolveTheme", () => {
  it.each([
    ["auto", false, "light"],
    ["auto", true, "dark"],
    ["light", true, "light"],
    ["dark", false, "dark"],
  ] as const)("resolves %s with prefersDark=%s to %s", (mode, prefersDark, theme) => {
    expect(resolveTheme(mode, prefersDark)).toBe(theme);
  });
});

describe("resolveTheme with a household default", () => {
  it("uses the household's default while the mode is auto, and the mode otherwise", () => {
    expect(resolveTheme("auto", false, "dark")).toBe("dark");
    expect(resolveTheme("auto", true, "light")).toBe("light");
    expect(resolveTheme("auto", true, "auto")).toBe("dark");
    expect(resolveTheme("light", true, "dark")).toBe("light");
  });
});

describe("the inline script", () => {
  it.each([
    [undefined, false, "light"],
    [undefined, true, "dark"],
    ["dark", false, "dark"],
    ["light", true, "light"],
    ["purple", true, "dark"],
    // A key every object has is still junk, not a theme.
    ["constructor", false, "light"],
  ])(
    "with %j stored and prefersDark=%s sets data-theme=%s before anything else runs",
    (stored, prefersDark, theme) => {
      const browser = fakeBrowser(prefersDark, stored);

      runScript(browser);

      expect(browser.theme()).toBe(theme);
    },
  );

  it("follows the household's default over the OS, and a stored choice over both (THM-1)", () => {
    const browser = fakeBrowser(false);
    browser.setDefault("dark");
    runScript(browser);
    expect(browser.theme()).toBe("dark");

    const chosen = fakeBrowser(true, "light");
    chosen.setDefault("dark");
    runScript(chosen);
    expect(chosen.theme()).toBe("light");
  });

  it("follows the OS while the mode is auto, and not once a theme is chosen", () => {
    const browser = fakeBrowser(false);
    globals.window = browser.win;
    globals.document = browser.doc;
    runScript(browser);

    browser.osChangesTo(true);
    expect(browser.theme()).toBe("dark");

    setThemeMode("light");
    browser.osChangesTo(false);
    browser.osChangesTo(true);
    expect(browser.theme()).toBe("light");
  });
});

describe("the functions", () => {
  it("read, store, and apply the mode, with auto as the default and for junk", () => {
    const browser = fakeBrowser(true, "junk");
    globals.window = browser.win;
    globals.document = browser.doc;

    expect(readThemeMode()).toBe("auto");
    applyTheme(readThemeMode());
    expect(browser.theme()).toBe("dark");

    setThemeMode("light");
    expect(readThemeMode()).toBe("light");
    expect(browser.theme()).toBe("light");

    setThemeMode("auto");
    expect(browser.win.localStorage.getItem(THEME_STORAGE_KEY)).toBeNull();
    expect(browser.theme()).toBe("dark");
  });
});

describe("subscribeThemeMode", () => {
  /**
   * The storage event another tab's write fires here.
   *
   * @param key - The key written.
   * @returns The event.
   */
  const storageEvent = (key: string) => Object.assign(new Event("storage"), { key });

  // More → Appearance kept its own last choice, which hid one made later in the sidebar or another tab.
  it("hears this tab's choices and another tab's theme writes, until unsubscribed", () => {
    const browser = fakeBrowser(false);
    globals.window = browser.win;
    globals.document = browser.doc;
    let heard = 0;
    const unsubscribe = subscribeThemeMode(() => {
      heard += 1;
    });

    setThemeMode("dusk");
    expect([heard, readThemeMode()]).toEqual([1, "dusk"]);
    browser.win.dispatchEvent(storageEvent(THEME_STORAGE_KEY));
    browser.win.dispatchEvent(storageEvent("lantern.other"));
    expect(heard).toBe(2);

    unsubscribe();
    setThemeMode("light");
    browser.win.dispatchEvent(storageEvent(THEME_STORAGE_KEY));
    expect(heard).toBe(2);
  });
});

describe("colour themes (THM-4)", () => {
  it("set their base theme and their name, in the script and the functions alike", () => {
    const stored = fakeBrowser(false, "harbor");
    runScript(stored);
    expect([stored.theme(), stored.palette()]).toEqual(["dark", "harbor"]);

    const household = fakeBrowser(true);
    household.setDefault("linen");
    runScript(household);
    expect([household.theme(), household.palette()]).toEqual(["light", "linen"]);

    globals.window = household.win;
    globals.document = household.doc;
    setThemeMode("dusk");
    expect([household.theme(), household.palette()]).toEqual(["dark", "dusk"]);
    setThemeMode("light");
    expect([household.theme(), household.palette()]).toEqual(["light", undefined]);
    setThemeMode("auto");
    expect([household.theme(), household.palette()]).toEqual(["light", "linen"]);
  });
});

describe("the seasonal choice (THM-4)", () => {
  // The script reads the month from Date and the functions from Temporal; both are the real today here.
  const { month } = Temporal.Now.plainDateISO();

  it("resolves to the season, half a year on south of the equator", () => {
    expect(resolveTheme("seasonal", true, "auto", "winter")).toBe("winter");
    expect(resolveTheme("auto", true, "seasonal", "summer")).toBe("summer");
    expect(resolveTheme("dark", false, "seasonal", "summer")).toBe("dark");

    const north = fakeBrowser(false, "seasonal");
    runScript(north);
    expect([north.theme(), north.palette()]).toEqual(["light", seasonOf(month, false)]);

    const south = fakeBrowser(true);
    south.setDefault("seasonal");
    south.setSouthern();
    runScript(south);
    expect(south.palette()).toBe(seasonOf(month, true));

    globals.window = south.win;
    globals.document = south.doc;
    applyTheme(readThemeMode());
    expect(south.palette()).toBe(seasonOf(month, true));
  });
});
