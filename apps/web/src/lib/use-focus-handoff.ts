// use-focus-handoff.ts: keeps the keyboard's focus in a list when the row holding it leaves the screen, a chore checked
// off or a request answered, handing it on as focus-handoff.ts decides instead of letting it fall to the page.
"use client";

import { useCallback, useEffect, useRef, type RefCallback } from "react";
import { handoffTarget } from "./focus-handoff";

/** Marks a row the focus can be handed to, and holds its key. */
const ROW = "data-focus-row";
/** Marks a row still on screen for its exit, which the focus isn't handed to. */
const LEAVING = "data-focus-leaving";
/**
 * What can take the focus in a row from the keyboard. A control kept out of the tab order on purpose, such as a list
 * item's drag handle, isn't one, so the places of a row's controls match wherever it shows, with or without its handle.
 */
const CONTROLS = ["a[href]", "button", "input", "select", "textarea", "[tabindex]"]
  .map((selector) => `${selector}:not([tabindex="-1"])`)
  .join(", ");

/** The control holding the focus in a list, or waiting to take it, with its row's key and its place in that row. */
interface Held {
  readonly element: HTMLElement;
  readonly key: string;
  readonly index: number;
}

/**
 * The attributes that make an element a row the focus can be handed to.
 *
 * @param key - The row's key: the same wherever the row shows, so a row that moves (a chore into Done) keeps the
 *   focus, and different for a row that should hand it on instead (a request moving to another section).
 * @param leaving - Whether the row is on its way out, still on screen for its exit (`useLeaving`).
 * @returns The attributes, to spread on the row's element.
 */
export function focusRowProps(
  key: string,
  leaving = false,
): { readonly "data-focus-row": string; readonly "data-focus-leaving"?: "" } {
  return leaving ? { [ROW]: key, [LEAVING]: "" } : { [ROW]: key };
}

/**
 * A row's controls, in order.
 *
 * @param row - The row.
 * @returns What in it can take the focus, disabled controls included, so places stay put while a queue is busy.
 */
function controlsOf(row: Element): HTMLElement[] {
  return Array.from(row.querySelectorAll<HTMLElement>(CONTROLS));
}

/**
 * The keys of a list's rows, in order, leaving rows included.
 *
 * @param container - The list.
 * @returns The keys.
 */
function rowKeys(container: HTMLElement): string[] {
  return Array.from(container.querySelectorAll(`[${ROW}]`), (row) => row.getAttribute(ROW) ?? "");
}

/**
 * The control a list hands the focus to once the row holding it has gone, read from the rows on screen now.
 *
 * @param container - The list.
 * @param before - The rows' keys while the focus was in it.
 * @param lost - The key of the row that held the focus.
 * @param index - The place of the control that held the focus in its row.
 * @returns The control, its row's key and its place there, and whether it can take the focus now; null with no row.
 */
function targetIn(
  container: HTMLElement,
  before: readonly string[],
  lost: string,
  index: number,
): (Held & { readonly ready: boolean }) | null {
  const rows = Array.from(
    container.querySelectorAll<HTMLElement>(`[${ROW}]:not([${LEAVING}])`),
    (element) => ({ key: element.getAttribute(ROW) ?? "", controls: controlsOf(element) }),
  );
  const chosen = handoffTarget(
    before,
    rows.map((row) => ({
      key: row.key,
      enabled: row.controls.map((control) => !control.matches(":disabled")),
    })),
    lost,
    index,
  );
  const row = chosen === null ? undefined : rows[chosen.row];
  const element = chosen === null ? undefined : row?.controls[chosen.control];
  if (chosen === null || row === undefined || element === undefined) return null;
  return { element, key: row.key, index: chosen.control, ready: chosen.ready };
}

/**
 * The control to focus once a row has left a list, for a dialog's final focus: a dialog's opener that left with the
 * row (a photo hidden from the viewer) can't take it back.
 *
 * @param container - The list, its rows marked with {@link focusRowProps}.
 * @param before - The rows' keys before the row left, in order.
 * @param lost - The key of the row that left.
 * @returns The first control of the row that moved, the next row, or the one before (`handoffTarget`), or null when
 *   none can take the focus.
 */
export function focusTargetAfter(
  container: HTMLElement,
  before: readonly string[],
  lost: string,
): HTMLElement | null {
  const found = targetIn(container, before, lost, 0);
  return found?.ready === true ? found.element : null;
}

/**
 * A control in the row with a key, wherever the row is now, for a dialog's final focus when the row it was opened
 * from may have moved (an item moved to another category) or be on its way out (a to-do checked from "Who did it?").
 * The focus put there is then handed on by the list's `useFocusHandoff` if the row leaves.
 *
 * @param container - The list, its rows marked with {@link focusRowProps}.
 * @param key - The row's key.
 * @param control - The control's place in the row, or `LAST_CONTROL` for its last; a disabled one gives the row's
 *   first enabled control instead (`handoffTarget`).
 * @returns The control, or null when no row has the key or none of its controls can take the focus. A row on its way
 *   out is taken only when no other row has the key.
 */
export function rowControl(
  container: ParentNode,
  key: string,
  control: number,
): HTMLElement | null {
  const rows = Array.from(container.querySelectorAll<HTMLElement>(`[${ROW}]`)).filter(
    (element) => element.getAttribute(ROW) === key,
  );
  const row = rows.find((element) => !element.hasAttribute(LEAVING)) ?? rows[0];
  if (row === undefined) return null;
  const controls = controlsOf(row);
  const chosen = handoffTarget(
    [key],
    [{ key, enabled: controls.map((element) => !element.matches(":disabled")) }],
    key,
    control,
  );
  return chosen?.ready === true ? (controls[chosen.control] ?? null) : null;
}

/**
 * Watches a list for the row holding the focus to leave, and hands the focus on.
 *
 * The control holding the focus is noted as it takes it, with the rows' keys then and after each change. A
 * MutationObserver sees the list change in the same task as React's commit: once the noted control is out of the page
 * and the focus is on the page itself, the focus goes where `handoffTarget` says, or to the fallback. A press anywhere
 * else, or the focus taken anywhere outside the list, forgets the control, so a row leaving later never pulls the focus
 * back from where the person went.
 *
 * NOTE: a target that is disabled for the moment, as a queue's buttons are while a decision is sent, takes the focus
 * once enabled, if nothing has taken it meanwhile: the observer watches `disabled` too.
 *
 * NOTE: after a press, the focus moves without scrolling (`preventScroll`), so a chore tapped on a display doesn't
 * scroll its column to Done; after a key, the browser scrolls the control into view, as WCAG 2.4.11 wants.
 *
 * @param container - The list, its rows marked with {@link focusRowProps}.
 * @param fallback - Where the focus goes when no row is left.
 * @returns Stops watching.
 */
function watchFocus(container: HTMLElement, fallback: () => HTMLElement | null): () => void {
  const page = container.ownerDocument;
  let held: Held | null = null;
  let waiting = false;
  let before: string[] = [];
  let pressed = false;

  const focus = (element: HTMLElement) => {
    element.focus({ preventScroll: pressed });
  };
  const handOn = (gone: Held) => {
    const found = targetIn(container, before, gone.key, gone.index);
    held = null;
    waiting = false;
    if (found === null) {
      const element = fallback();
      if (element !== null) focus(element);
    } else if (found.ready) {
      // Taking the focus notes it as held again (onFocusIn).
      focus(found.element);
    } else {
      held = { element: found.element, key: found.key, index: found.index };
      waiting = true;
    }
  };
  const onFocusIn = (event: FocusEvent) => {
    waiting = false;
    held = null;
    const { target } = event;
    if (!(target instanceof HTMLElement) || !container.contains(target)) return;
    const row = target.closest(`[${ROW}]`);
    if (row === null || !container.contains(row)) return;
    held = {
      element: target,
      key: row.getAttribute(ROW) ?? "",
      index: controlsOf(row).indexOf(target),
    };
    before = rowKeys(container);
  };
  const onPointerDown = (event: PointerEvent) => {
    pressed = true;
    if (held !== null && !(event.target instanceof Node && held.element.contains(event.target))) {
      held = null;
      waiting = false;
    }
  };
  const onKeyDown = () => {
    pressed = false;
  };
  const observer = new MutationObserver(() => {
    const noted = held;
    if (noted === null) return;
    const active = page.activeElement;
    const lost = active === null || active === page.body || !active.isConnected;
    if (!lost) {
      waiting = false;
    } else if (!noted.element.isConnected) {
      handOn(noted);
    } else if (waiting && !noted.element.matches(":disabled")) {
      waiting = false;
      focus(noted.element);
    }
    // The keys as they are now, for the next change; none are needed once no row holds the focus.
    if (held !== null) before = rowKeys(container);
  });
  page.addEventListener("focusin", onFocusIn, true);
  page.addEventListener("pointerdown", onPointerDown, true);
  page.addEventListener("keydown", onKeyDown, true);
  observer.observe(container, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ["disabled"],
  });
  return () => {
    observer.disconnect();
    page.removeEventListener("focusin", onFocusIn, true);
    page.removeEventListener("pointerdown", onPointerDown, true);
    page.removeEventListener("keydown", onKeyDown, true);
  };
}

/**
 * Keeps the focus in a list as its rows leave (WCAG 2.4.3): when the row holding it goes, the focus moves to the same
 * row if it moved (a chore checked off, under Done), else the next row, else the one before, else the fallback. Mark
 * each row with {@link focusRowProps}, and put the returned ref on an element that holds every row and stays while
 * they come and go.
 *
 * @param fallback - Where the focus goes once no row is left, such as the screen's heading (which needs
 *   `tabIndex={-1}`); by default the list's element itself, when it has a `tabIndex`.
 * @returns The ref for the list's element.
 *
 * Side effects: while the element is on the page, listens for focus, presses, and keys on the document, observes the
 * element's subtree, and moves the focus.
 */
export function useFocusHandoff(fallback?: () => HTMLElement | null): RefCallback<HTMLElement> {
  // The latest fallback, read when a row leaves, so the ref itself never changes and the watch isn't restarted.
  const fallbackRef = useRef(fallback);
  useEffect(() => {
    fallbackRef.current = fallback;
  });
  return useCallback(
    (container: HTMLElement | null) =>
      container === null
        ? undefined
        : watchFocus(
            container,
            () =>
              fallbackRef.current?.() ?? (container.hasAttribute("tabindex") ? container : null),
          ),
    [],
  );
}
