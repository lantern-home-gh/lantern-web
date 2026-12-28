// reload-dark.test.ts: carrying the screensaver across a new build's reload (#1645): the mark in sessionStorage, when
// the reload fades first, the inline script that starts the page dark, and how the dark start lifts.

import { describe, expect, it } from "vitest";
import {
  DARK_LIFT_MS,
  DARK_START_MAX_MS,
  DARK_START_SCRIPT,
  MARK_FRESH_MS,
  RELOAD_FADE_MS,
  SAVER_RELOAD_KEY,
  clearSaverReload,
  darkStartStep,
  liftDarkStart,
  reloadWait,
  writeSaverReload,
} from "./reload-dark";

/**
 * A sessionStorage in memory.
 *
 * @param entries - What it holds to begin with.
 * @returns The storage, with its map to look into.
 */
function memoryStorage(entries: Record<string, string> = {}) {
  const map = new Map(Object.entries(entries));
  return {
    map,
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => {
      map.set(key, value);
    },
    removeItem: (key: string) => {
      map.delete(key);
    },
  };
}

/**
 * Timers run by hand, in order of when they're due.
 *
 * @returns The `setTimeout` to hand over, and `advance` to move the clock on.
 */
function manualTimers() {
  let clock = 0;
  const queue: { at: number; run: () => void }[] = [];
  return {
    setTimeout: (run: () => void, ms: number) => {
      queue.push({ at: clock + ms, run });
    },
    advance(ms: number) {
      clock += ms;
      for (;;) {
        queue.sort((a, b) => a.at - b.at);
        const next = queue[0];
        if (next === undefined || next.at > clock) return;
        queue.shift();
        next.run();
      }
    },
  };
}

/** The inline script with the page's globals as its parameters. */
type InlineScript = (
  document: unknown,
  window: unknown,
  date: unknown,
  setTimeout: unknown,
) => void;

/**
 * The inline script, compiled as the page runs it, with its globals passed in.
 *
 * @returns The script as a function.
 */
function inlineScript(): InlineScript {
  // eslint-disable-next-line no-new-func, @typescript-eslint/no-implied-eval -- the repository's own constant, run as the page does
  return new Function(
    "document",
    "window",
    "Date",
    "setTimeout",
    DARK_START_SCRIPT,
  ) as InlineScript;
}

/**
 * Runs the inline script against a fake page.
 *
 * @param stored - The mark in sessionStorage, if any.
 * @param now - The page's clock.
 * @returns The page's root dataset, its storage, and its timers.
 */
function runScript(stored: string | null, now: number) {
  const dataset: Record<string, string | undefined> = {};
  const storage = memoryStorage(stored === null ? {} : { [SAVER_RELOAD_KEY]: stored });
  const timers = manualTimers();
  inlineScript()(
    { documentElement: { dataset } },
    { sessionStorage: storage },
    { now: () => now },
    timers.setTimeout,
  );
  return { dataset, storage, timers };
}

/**
 * An element's attributes in memory, as far as `liftDarkStart` uses them.
 *
 * @param mark - The `data-reload-dark` it starts with, if any.
 * @returns The element.
 */
function fakeRoot(mark?: string) {
  const attributes = new Map<string, string>(
    mark === undefined ? [] : [["data-reload-dark", mark]],
  );
  return {
    getAttribute: (name: string) => attributes.get(name) ?? null,
    setAttribute: (name: string, value: string) => {
      attributes.set(name, value);
    },
    removeAttribute: (name: string) => {
      attributes.delete(name);
    },
    mark: () => attributes.get("data-reload-dark"),
  };
}

describe("writeSaverReload and clearSaverReload", () => {
  it("writes the time of the reload and clears it", () => {
    const storage = memoryStorage();
    writeSaverReload(storage, 1_000);
    expect(storage.map.get(SAVER_RELOAD_KEY)).toBe("1000");
    clearSaverReload(storage);
    expect(storage.map.has(SAVER_RELOAD_KEY)).toBe(false);
  });

  // Private mode or blocked storage must never stop the reload itself.
  it("ignores storage that throws, or none", () => {
    const throwing = {
      setItem: () => {
        throw new Error("blocked");
      },
      removeItem: () => {
        throw new Error("blocked");
      },
    };
    expect(() => {
      writeSaverReload(throwing, 1);
      clearSaverReload(throwing);
      writeSaverReload(null, 1);
      clearSaverReload(null);
    }).not.toThrow();
  });
});

describe("reloadWait", () => {
  it("fades the screensaver to black before reloading", () => {
    expect(reloadWait({ saverShowing: true, asleep: false })).toBeGreaterThan(RELOAD_FADE_MS);
  });

  it("reloads at once without the screensaver, or under night mode, which is already dark", () => {
    expect(reloadWait({ saverShowing: false, asleep: false })).toBe(0);
    expect(reloadWait({ saverShowing: true, asleep: true })).toBe(0);
    expect(reloadWait({ saverShowing: false, asleep: true })).toBe(0);
  });
});

describe("DARK_START_SCRIPT", () => {
  it("starts the page dark after a fresh mark, and removes the mark", () => {
    const { dataset, storage } = runScript("10000", 12_000);
    expect(dataset.reloadDark).toBe("on");
    expect(storage.map.has(SAVER_RELOAD_KEY)).toBe(false);
  });

  // A reload by hand later in the same tab, or a mark a crash left behind, starts as any other page.
  it("starts as usual without a mark, with a stale one, or with one from the future", () => {
    expect(runScript(null, 5_000).dataset.reloadDark).toBeUndefined();
    const stale = runScript("10000", 10_000 + MARK_FRESH_MS);
    expect(stale.dataset.reloadDark).toBeUndefined();
    expect(stale.storage.map.has(SAVER_RELOAD_KEY)).toBe(false);
    expect(runScript("20000", 10_000).dataset.reloadDark).toBeUndefined();
    expect(runScript("garbage", 10_000).dataset.reloadDark).toBeUndefined();
  });

  // The photos may never come, or the shell never mount (a revoked display): the page must not stay black.
  it("lifts itself, fading, if nothing has by its deadline", () => {
    const { dataset, timers } = runScript("10000", 10_500);
    timers.advance(DARK_START_MAX_MS - 1);
    expect(dataset.reloadDark).toBe("on");
    timers.advance(1);
    expect(dataset.reloadDark).toBe("lifting");
    timers.advance(DARK_LIFT_MS);
    expect(dataset.reloadDark).toBeUndefined();
  });

  it("leaves alone a dark start the shell already lifted", () => {
    const { dataset, timers } = runScript("10000", 10_500);
    delete dataset.reloadDark;
    timers.advance(DARK_START_MAX_MS + DARK_LIFT_MS);
    expect(dataset.reloadDark).toBeUndefined();
  });

  it("does nothing where sessionStorage throws", () => {
    const dataset: Record<string, string> = {};
    expect(() => {
      inlineScript()(
        { documentElement: { dataset } },
        {
          get sessionStorage(): never {
            throw new Error("blocked");
          },
        },
        Date,
        setTimeout,
      );
    }).not.toThrow();
    expect(dataset.reloadDark).toBeUndefined();
  });
});

describe("darkStartStep", () => {
  it("goes at once beneath the screensaver once it shows", () => {
    expect(darkStartStep({ saverShowing: true, saverMayStart: true })).toBe("cut");
  });

  it("holds while the screensaver's photos are on the way", () => {
    expect(darkStartStep({ saverShowing: false, saverMayStart: true })).toBe("hold");
  });

  // Night mode, a PIN unlock, or the screensaver turned off: waiting for photos would only keep the screen black.
  it("fades to show the screen when the screensaver can't start", () => {
    expect(darkStartStep({ saverShowing: false, saverMayStart: false })).toBe("fade");
  });
});

describe("liftDarkStart", () => {
  it("cuts at once", () => {
    const root = fakeRoot("on");
    liftDarkStart(root, "cut");
    expect(root.mark()).toBeUndefined();
  });

  it("fades, then removes the mark", () => {
    const root = fakeRoot("on");
    const timers = manualTimers();
    liftDarkStart(root, "fade", timers.setTimeout);
    expect(root.mark()).toBe("lifting");
    timers.advance(DARK_LIFT_MS);
    expect(root.mark()).toBeUndefined();
  });

  // A touch while it fades cuts it; the fade's timer must not bring anything back.
  it("leaves a mark cut during the fade alone", () => {
    const root = fakeRoot("on");
    const timers = manualTimers();
    liftDarkStart(root, "fade", timers.setTimeout);
    liftDarkStart(root, "cut");
    timers.advance(DARK_LIFT_MS);
    expect(root.mark()).toBeUndefined();
  });

  it("doesn't fade a dark start already gone", () => {
    const root = fakeRoot();
    liftDarkStart(root, "fade", () => {
      throw new Error("no timer expected");
    });
    expect(root.mark()).toBeUndefined();
  });
});
