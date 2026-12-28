// reload-dark.ts: carrying the screensaver across a new build's reload: the fade to black before it, the mark in
// sessionStorage, the inline script that starts the reloaded page dark, and how that dark start lifts.

// A display reloads for a new build at its next idle moment (DSP-9), usually while the screensaver shows. Without this
// the reload cut from the slideshow to a blank page, then to the display's screen, and the screensaver waited out its
// idle minutes again (#1645). Now the slideshow fades to black, the page reloads black (paint holding keeps the old
// page's last frame until the new one paints, so black meets black), and the screensaver starts again as soon as its
// photos are back, its first photo fading in from black. Nothing on the screensaver changes without a transition.

/** Where a display marks that it's reloading during its screensaver: the epoch milliseconds it reloaded at. */
export const SAVER_RELOAD_KEY = "lantern.screensaverReload";

/**
 * How long the slideshow takes to fade to black before the reload, as long as its own fade in (screensaver-overlay.tsx).
 * The reload waits a little past it, so the last frame is fully black.
 */
export const RELOAD_FADE_MS = 1_500;

/** The wait for the reload past the fade, so the frame paint holding keeps is black. */
const RELOAD_GRACE_MS = 150;

/** How long a mark counts: a reload that took longer, or a mark a crash left behind, doesn't start the page dark. */
export const MARK_FRESH_MS = 60_000;

/** How long the reloaded page stays dark at most: its photos haven't come by then, or the shell never mounted. */
export const DARK_START_MAX_MS = 10_000;

/**
 * How long the dark start takes to lift when the screensaver can't start, matching the transition on
 * `html[data-reload-dark]::after` in globals.css.
 */
export const DARK_LIFT_MS = 1_500;

/**
 * Runs while the HTML is parsed, before the first paint: a fresh mark makes `<html data-reload-dark="on">`, which
 * globals.css covers black, and is removed either way, so a later reload by hand starts as usual. If nothing lifts the
 * dark start within {@link DARK_START_MAX_MS} (no photos, or a page without the shell, such as a revoked display's), it
 * lifts itself. Plain ES5 in a string, since it runs before any bundle; `reload-dark.test.ts` runs it.
 */
export const DARK_START_SCRIPT = [
  "try{",
  "var r=document.documentElement,s=window.sessionStorage,",
  `v=s.getItem(${JSON.stringify(SAVER_RELOAD_KEY)});`,
  `s.removeItem(${JSON.stringify(SAVER_RELOAD_KEY)});`,
  "var a=v===null?NaN:Date.now()-Number(v);",
  `if(a>=0&&a<${String(MARK_FRESH_MS)}){`,
  'r.dataset.reloadDark="on";',
  "setTimeout(function(){",
  'if(r.dataset.reloadDark!=="on")return;',
  'r.dataset.reloadDark="lifting";',
  'setTimeout(function(){if(r.dataset.reloadDark==="lifting")delete r.dataset.reloadDark},',
  `${String(DARK_LIFT_MS)})`,
  `},${String(DARK_START_MAX_MS)})`,
  "}",
  "}catch(e){}",
].join("");

/** The part of `Storage` the mark needs; null where storage is unavailable. */
type MarkStorage = Pick<Storage, "setItem" | "removeItem"> | null;

/**
 * Marks that the display is reloading during its screensaver, for {@link DARK_START_SCRIPT} on the page that loads.
 *
 * @param storage - The tab's sessionStorage, or null.
 * @param now - The time, in epoch milliseconds.
 *
 * Side effects: writes {@link SAVER_RELOAD_KEY}; blocked storage only loses the dark start.
 */
export function writeSaverReload(storage: MarkStorage, now: number): void {
  try {
    storage?.setItem(SAVER_RELOAD_KEY, String(now));
  } catch {
    // Private mode or blocked storage: the reloaded page starts as any other, and the reload still happens.
  }
}

/**
 * Forgets the mark, as when a touch stops the fade before the reload.
 *
 * @param storage - The tab's sessionStorage, or null.
 *
 * Side effects: removes {@link SAVER_RELOAD_KEY}.
 */
export function clearSaverReload(storage: MarkStorage): void {
  try {
    storage?.removeItem(SAVER_RELOAD_KEY);
  } catch {
    // Blocked storage held no mark to forget.
  }
}

/**
 * The tab's sessionStorage, or null where reading it throws (blocked storage).
 *
 * @returns The storage, or null.
 */
export function sessionStore(): Storage | null {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

/** What decides how a display reloads for a new build. */
export interface ReloadState {
  /** The screensaver shows, not covered by night mode. */
  readonly saverShowing: boolean;
  /** The night overlay covers the screen: it is already dark, and the reloaded page is dark from its first frame. */
  readonly asleep: boolean;
}

/**
 * How long a display waits before reloading for a new build: the screensaver fades to black first, and anything else
 * reloads at once.
 *
 * @param state - Whether the screensaver shows and whether night mode covers it.
 * @returns The wait in milliseconds; 0 to reload now, without marking the reload.
 */
export function reloadWait(state: ReloadState): number {
  if (state.asleep || !state.saverShowing) return 0;
  return RELOAD_FADE_MS + RELOAD_GRACE_MS;
}

/** What the dark start does next: stay, go at once beneath the screensaver, or fade to show the screen. */
export type DarkStartStep = "hold" | "cut" | "fade";

/** What decides how a dark start lifts. */
export interface DarkStartState {
  /** The screensaver shows: it's black until its first photo fades in, so the dark start can go at once. */
  readonly saverShowing: boolean;
  /**
   * Whether the screensaver can still start once its photos are back: it's on, in the plan, and nothing holds it off
   * (night mode, a PIN unlock, a screen kept awake).
   */
  readonly saverMayStart: boolean;
}

/**
 * The dark start's next step; {@link DARK_START_SCRIPT} lifts it after {@link DARK_START_MAX_MS} if it still holds, and
 * a touch takes it away at once.
 *
 * @param state - Whether the screensaver shows and whether it still can.
 * @returns `cut` once it shows, `fade` when it can't start, and `hold` while its photos are on the way.
 */
export function darkStartStep(state: DarkStartState): DarkStartStep {
  if (state.saverShowing) return "cut";
  return state.saverMayStart ? "hold" : "fade";
}

/** The element the dark start marks, as far as lifting it goes. */
type DarkRoot = Pick<Element, "getAttribute" | "setAttribute" | "removeAttribute">;

/** The attribute the inline script sets and globals.css covers black. */
const DARK_ATTRIBUTE = "data-reload-dark";

/**
 * Lifts the dark start: at once, or fading over {@link DARK_LIFT_MS}.
 *
 * @param root - `document.documentElement`.
 * @param how - `cut` or `fade`.
 * @param later - The timer to use; tests pass a fake.
 *
 * Side effects: changes or removes `data-reload-dark` on the root; a timer while it fades.
 */
export function liftDarkStart(
  root: DarkRoot,
  how: "cut" | "fade",
  later: (run: () => void, ms: number) => unknown = setTimeout,
): void {
  if (how === "cut") {
    root.removeAttribute(DARK_ATTRIBUTE);
    return;
  }
  if (root.getAttribute(DARK_ATTRIBUTE) !== "on") return;
  root.setAttribute(DARK_ATTRIBUTE, "lifting");
  later(() => {
    if (root.getAttribute(DARK_ATTRIBUTE) === "lifting") root.removeAttribute(DARK_ATTRIBUTE);
  }, DARK_LIFT_MS);
}
