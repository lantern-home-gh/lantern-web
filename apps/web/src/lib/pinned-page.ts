// pinned-page.ts: keeps the app's page where the shell covers the screen: a drag that would scroll nothing never reaches
// the page, and a pan iPadOS left after typing is undone.
"use client";

import { useEffect } from "react";

/** Off by more than this, the page is pinch-zoomed and its pan is the person's own. */
const ZOOMED = 0.01;

/** Input types that bring up no keyboard, so a pan can't be keeping them in view. */
const NO_KEYBOARD = new Set([
  "button",
  "checkbox",
  "color",
  "file",
  "hidden",
  "image",
  "radio",
  "range",
  "reset",
  "submit",
]);

/** Overflow values that let an element scroll. */
const SCROLLS = new Set(["auto", "scroll", "overlay"]);

/** What a drag reads of an element it passes through: whether it scrolls up and down. */
export interface ScrollBox {
  readonly overflowY: string;
  readonly scrollHeight: number;
  readonly clientHeight: number;
}

/**
 * Whether a finger's move may go to the browser: a move over an element that scrolls up and down, at its end or not. A
 * sideways move always may: the page is as wide as the window, so only rows and boards scroll that way.
 *
 * NOTE: a move past a list's end goes to the browser too, which bounces the list; the screen's frame
 * (`overscroll-contain`) keeps that from the page. WebKit decides on a touch's first move whether the touch scrolls, so
 * cancelling a move past the end, as this once did, left the screen ignoring the whole touch, even once the finger
 * turned back, until it lifted (#1589).
 *
 * @param boxes - The element touched and its ancestors up to the shell, the nearest first.
 * @param dx - How far the finger moved right since the last move.
 * @param dy - How far it moved down.
 * @returns True when an element under the finger scrolls up and down, or the move is sideways or no move at all.
 */
export function dragScrolls(boxes: readonly ScrollBox[], dx: number, dy: number): boolean {
  if (dy === 0 || Math.abs(dx) > Math.abs(dy)) return true;
  return boxes.some((box) => SCROLLS.has(box.overflowY) && box.scrollHeight > box.clientHeight);
}

/**
 * The elements a touch passes through, from its target up to the shell, as {@link dragScrolls} reads them; only those
 * holding more than they show, the others being unable to scroll.
 *
 * @param target - The element touched.
 * @param shell - The app's shell.
 * @returns The boxes, the nearest first.
 */
function scrollBoxes(target: Element, shell: Element): ScrollBox[] {
  const boxes: ScrollBox[] = [];
  for (let node: Element | null = target; node !== null; node = node.parentElement) {
    if (node.scrollHeight > node.clientHeight) {
      boxes.push({
        overflowY: getComputedStyle(node).overflowY,
        scrollHeight: node.scrollHeight,
        clientHeight: node.clientHeight,
      });
    }
    if (node === shell) break;
  }
  return boxes;
}

/** What settling reads of the focused element: enough to tell a field that brings up the keyboard. */
export interface Focused {
  readonly tagName: string;
  readonly type?: string;
  readonly isContentEditable?: boolean;
}

/** The parts of `window` settling reads and calls, so a test can hand in its own. */
export interface PageView {
  readonly scrollY: number;
  readonly visualViewport: Pick<VisualViewport, "offsetTop" | "scale"> | null;
  readonly document: { readonly activeElement: Focused | null };
  scrollTo: (x: number, y: number) => void;
}

/**
 * Whether the focused element takes typing, and so may have the keyboard up: the screen transitions and the bottom bar
 * read it too.
 *
 * @param element - The focused element, if any.
 * @returns True for a text field, a text area, or editable content.
 */
export function takesTyping(element: Focused | null): boolean {
  if (element === null) return false;
  if (element.isContentEditable === true || element.tagName === "TEXTAREA") return true;
  return element.tagName === "INPUT" && !NO_KEYBOARD.has(element.type ?? "text");
}

/**
 * Scrolls the page back to its top when it was left panned. Not while a field takes typing, since that pan keeps the
 * field above the keyboard, and not while the page is pinch-zoomed.
 *
 * @param view - The window, or a test's stand-in.
 * @returns True when it scrolled.
 */
export function settlePage(view: PageView): boolean {
  const viewport = view.visualViewport;
  if (viewport !== null && Math.abs(viewport.scale - 1) > ZOOMED) return false;
  if (takesTyping(view.document.activeElement)) return false;
  if (view.scrollY === 0 && (viewport === null || viewport.offsetTop === 0)) return false;
  view.scrollTo(0, 0);
  return true;
}

/**
 * Keeps the app's page at its top, where the pinned shell covers the screen, while the shell is mounted.
 *
 * NOTE: iPadOS pans the page to show a field being typed in, even though the document doesn't scroll, and could leave
 * it panned once the keyboard went away. The shell then sat above the screen, cut off at the top, with an empty band
 * under it. No drag could undo that, since the document is `overflow: clip` (globals.css; #761, #1139). So the page is
 * settled when focus leaves a field, and whenever the viewport moves or resizes while nothing takes typing.
 *
 * NOTE: a drag that began where nothing scrolls, such as the sidebar's footer, went to the page, which iPadOS moved up
 * past its end, cut off at the top over the same band; `overscroll-behavior: none` on the page didn't stop it in Chrome
 * on an iPad (#1172, #1175). So a one-finger move inside the shell over nothing that scrolls up and down is cancelled
 * before the browser acts on it. Pinch zoom (two fingers), sideways moves, and moves over a screen or a list, even at
 * its end (#1589), pass; dialogs render outside the shell and keep their own handling.
 *
 * Side effects: scrolls the window; listens to the visual viewport, the window's scroll, focus leaving an element, and
 * touches, cancelling the moves above.
 */
export function usePinnedPage(): void {
  useEffect(() => {
    let frame = 0;
    const settle = () => {
      settlePage(window);
    };
    // Focus leaving a field reaches the next one, if any, only after this event, so the check waits a frame.
    const settleLater = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(settle);
    };
    // Where the finger was at the last move, for each move's direction.
    let last: { x: number; y: number } | null = null;
    const touchStart = (event: TouchEvent) => {
      const touch = event.touches.length === 1 ? event.touches[0] : undefined;
      last = touch === undefined ? null : { x: touch.clientX, y: touch.clientY };
    };
    const touchMove = (event: TouchEvent) => {
      const touch = event.touches.length === 1 ? event.touches[0] : undefined;
      if (touch === undefined || last === null || !event.cancelable) return;
      const dx = touch.clientX - last.x;
      const dy = touch.clientY - last.y;
      last = { x: touch.clientX, y: touch.clientY };
      const { target } = event;
      if (!(target instanceof Element)) return;
      const shell = target.closest("[data-app-shell]");
      // A slider's thumb moves with the finger itself.
      if (shell === null || target.closest('input[type="range"]') !== null) return;
      if (!dragScrolls(scrollBoxes(target, shell), dx, dy)) event.preventDefault();
    };
    const viewport = window.visualViewport;
    settle();
    viewport?.addEventListener("resize", settle);
    viewport?.addEventListener("scroll", settle);
    window.addEventListener("scroll", settle);
    document.addEventListener("focusout", settleLater);
    document.addEventListener("touchstart", touchStart, { passive: true });
    // Not passive, so a move can be cancelled before the browser scrolls the page with it.
    document.addEventListener("touchmove", touchMove, { passive: false });
    return () => {
      cancelAnimationFrame(frame);
      viewport?.removeEventListener("resize", settle);
      viewport?.removeEventListener("scroll", settle);
      window.removeEventListener("scroll", settle);
      document.removeEventListener("focusout", settleLater);
      document.removeEventListener("touchstart", touchStart);
      document.removeEventListener("touchmove", touchMove);
    };
  }, []);
}
