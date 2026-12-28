// screen-cover.ts: whether something covers the app's screen, for the phone's bottom bar to step aside: the keyboard,
// or a dialog, sheet, or full-screen mode (cook mode, routine mode, the photo viewer, the welcome).
"use client";

import { useSyncExternalStore } from "react";
import { takesTyping } from "./pinned-page";

/** How long the keyboard still counts as up once no field that takes typing has the focus (#1926). */
export const KEYBOARD_DOWN_DELAY_MS = 400;

/** The timers {@link keyboardWatch} uses: the page's own, or a test's. */
export interface WatchTimers {
  readonly set: (run: () => void, ms: number) => ReturnType<typeof setTimeout>;
  readonly clear: (handle: ReturnType<typeof setTimeout>) => void;
}

const PAGE_TIMERS: WatchTimers = {
  set: (run, ms) => setTimeout(run, ms),
  clear: (handle) => {
    clearTimeout(handle);
  },
};

/** Whether the keyboard counts as up, kept from focus changes, for {@link useKeyboardUp}. */
export interface KeyboardWatch {
  /** Whether it counts as up now. */
  readonly read: () => boolean;
  /** Reads the focus again: called on every focusin and focusout. */
  readonly focusMoved: () => void;
  /** Calls the listener whenever it changes; returns the unsubscribe. */
  readonly subscribe: (listener: () => void) => () => void;
}

/**
 * Whether the on-screen keyboard counts as up: at once when a field that takes typing gets the focus, and down only once
 * none has had it for {@link KEYBOARD_DOWN_DELAY_MS}, so the focus moving from field to field never counts as down.
 *
 * NOTE: while the keyboard is up, the screen's end drops the bottom bar's room (#1885, #1887), and when it goes down
 * the room comes back. A press on a button takes the focus from the field at its pointerdown, so with the room back at
 * once, the screen moved under the press before its pointerup. On a screen scrolled to its end the press landed
 * elsewhere and was lost (CAL-5's E2E test caught it; #1926). Going down late lets the press end first.
 *
 * @param isTyping - Whether a field that takes typing has the focus now.
 * @param timers - The timers to wait with; the page's by default.
 * @returns The watch, down until {@link KeyboardWatch.focusMoved} is first called.
 */
export function keyboardWatch(
  isTyping: () => boolean,
  timers: WatchTimers = PAGE_TIMERS,
): KeyboardWatch {
  let up = false;
  let pending: ReturnType<typeof setTimeout> | undefined;
  const listeners = new Set<() => void>();
  const change = (next: boolean): void => {
    if (next === up) return;
    up = next;
    for (const listener of listeners) listener();
  };
  return {
    read: () => up,
    focusMoved: () => {
      if (isTyping()) {
        if (pending !== undefined) timers.clear(pending);
        pending = undefined;
        change(true);
      } else if (up && pending === undefined) {
        pending = timers.set(() => {
          pending = undefined;
          if (!isTyping()) change(false);
        }, KEYBOARD_DOWN_DELAY_MS);
      }
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

/** The page's one watch, made on first use. */
let pageWatch: KeyboardWatch | undefined;

/**
 * The page's watch, following focus moving anywhere in the document. Its listeners stay for the page's life, since
 * every screen of the app's shell reads it.
 *
 * @returns The watch.
 */
function documentWatch(): KeyboardWatch {
  if (pageWatch === undefined) {
    const watch = keyboardWatch(() => takesTyping(document.activeElement));
    document.addEventListener("focusin", watch.focusMoved);
    document.addEventListener("focusout", watch.focusMoved);
    watch.focusMoved();
    pageWatch = watch;
  }
  return pageWatch;
}

/**
 * Whether the on-screen keyboard may be up: a field that takes typing has the focus, or had it a moment ago
 * ({@link keyboardWatch}). Read from the focus rather than the viewport, since the iOS app shrinks its web view for the
 * keyboard, which leaves the viewport no smaller than the window.
 *
 * @returns True while a text field, a text area, or editable content is focused, and for a moment after; false on the
 * server.
 */
export function useKeyboardUp(): boolean {
  return useSyncExternalStore(
    (onChange) => documentWatch().subscribe(onChange),
    () => documentWatch().read(),
    () => false,
  );
}

/**
 * Follows the page's elements being made inert or hidden from screen readers, which is what a modal does to
 * everything outside it, and dialogs appearing, opening, and closing.
 *
 * @param onChange - Called when that may have changed.
 * @returns The unsubscribe.
 */
function subscribeModal(onChange: () => void): () => void {
  const observer = new MutationObserver(onChange);
  observer.observe(document.body, {
    attributes: true,
    attributeFilter: ["inert", "aria-hidden", "data-open"],
    childList: true,
    subtree: true,
  });
  return () => {
    observer.disconnect();
  };
}

/** An open dialog or alert dialog: Base UI's sheets, drawers, dialogs, and full-screen modes, marked `data-open`. */
const OPEN_DIALOG = '[role="dialog"][data-open], [role="alertdialog"][data-open]';

/**
 * Whether a modal covers the app's shell.
 *
 * NOTE: Base UI's modal dialogs, sheets, and drawers (every full-screen mode is one) mark everything outside them
 * `inert` or `aria-hidden`, but never an ancestor of an `[aria-live]` element, so announcements still reach screen
 * readers. On a screen with a live region inside the shell (the budget's Month page), nothing above the shell was
 * marked, and the native bar stayed over the sheet (#1716). So an open dialog counts too. Popovers and menus aren't
 * dialogs and leave both alone.
 *
 * @returns True while one is open; false on the server.
 */
export function useBehindModal(): boolean {
  return useSyncExternalStore(subscribeModal, coveredByModal, () => false);
}

/**
 * Whether a modal covers the app's shell now, as {@link useBehindModal} reads it: for a check at one moment, such as a
 * touch beginning.
 *
 * @returns True while a dialog is open or the shell is marked inert or hidden.
 */
export function coveredByModal(): boolean {
  return (
    document.querySelector(OPEN_DIALOG) !== null ||
    document.querySelector("[data-app-shell]")?.closest('[inert], [aria-hidden="true"]') != null
  );
}
