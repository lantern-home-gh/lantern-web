// use-row-moves.ts: slides a list's rows from where they stood to where they stand once the list is reordered, so a row
// that moves within its list, such as a chore into the done ones, travels there rather than jumping (#2045).
"use client";

import { SCALE } from "@app/shared";
import { useCallback, useLayoutEffect, useRef, type RefCallback } from "react";

/** Marks an element that slides when its list is reordered, and holds its key. */
const ROW = "data-move-row";

/** A slide's name, so a newer one can end it. */
const MOVE_ID = "row-move";

/** How long a slide takes, in ms: the tokens' slowest transition. */
const MOVE_MS = Number.parseFloat(SCALE.motion.slow);

/** Where each row stands, by key: its top's distance from the list's top, in the list's own CSS pixels. */
export type RowTops = ReadonlyMap<string, number>;

/**
 * The attributes that make an element a row that slides to its new place when its list is reordered.
 *
 * @param key - The row's key, the same wherever the row shows in the list, so a row that moves to another part of it
 *   (a chore into Done) slides from where it was.
 * @returns The attributes, to spread on the row's element.
 */
export function moveRowProps(key: string): { readonly "data-move-row": string } {
  return { [ROW]: key };
}

/**
 * How far each row that moved has to be put back to stand where it was, which its slide then takes away.
 *
 * @param before - Where the rows stood before the list was reordered.
 * @param after - Where they stand now.
 * @returns Each moved row's offset, by key, in the list's CSS pixels (positive when it moved up); rows new to the list,
 *   gone from it, or standing where they were are left out.
 */
export function rowShifts(before: RowTops, after: RowTops): Map<string, number> {
  const shifts = new Map<string, number>();
  for (const [key, top] of after) {
    const was = before.get(key);
    // NOTE: less than half a pixel is rounding, not a move.
    if (was !== undefined && Math.abs(was - top) >= 0.5) shifts.set(key, was - top);
  }
  return shifts;
}

/**
 * The list's rows.
 *
 * @param list - The list.
 * @returns Its elements marked with {@link moveRowProps}, in order.
 */
function rowElements(list: HTMLElement): HTMLElement[] {
  return Array.from(list.querySelectorAll<HTMLElement>(`[${ROW}]`));
}

/**
 * Where the list's rows stand now, as drawn, slides under way included.
 *
 * Home's grid draws its cards zoomed (`--home-scale`), and a translate is in the list's own pixels, which the zoom
 * scales: distances on screen are divided by the zoom, read as the layout editor reads it, the list's width on screen
 * over its own CSS width. Measured from the list's top, a scroll in between changes nothing.
 *
 * @param list - The list.
 * @returns Each row's top.
 */
function rowTops(list: HTMLElement): RowTops {
  const box = list.getBoundingClientRect();
  const own = Number.parseFloat(getComputedStyle(list).width);
  const zoom = own > 0 && box.width > 0 ? box.width / own : 1;
  return new Map(
    rowElements(list).map((row) => [
      row.getAttribute(ROW) ?? "",
      (row.getBoundingClientRect().top - box.top) / zoom,
    ]),
  );
}

/** What was read just before a reorder: where the rows stood, and the control in the list holding the focus. */
interface Taken {
  readonly tops: RowTops;
  readonly focused: HTMLElement | null;
  /** Whether that focus came from the keyboard, so following the row may scroll the page. */
  readonly keyboard: boolean;
}

/**
 * Slides a list's rows to their new places when its order changes: call `before` just before the change that reorders
 * it, then each row whose place changed starts where it stood and slides to where it is (FLIP). Put `ref` on an element
 * that holds every row, and mark each row with {@link moveRowProps}. Reduced motion moves them at once.
 *
 * @param order - The rows' keys in order, or anything else that changes exactly when the list is reordered.
 * @returns The ref for the list, and `before`, which reads where the rows stand.
 *
 * Side effects: after a reorder, animates the moved rows' transform, and gives the focus back to a control in a row
 * that React moved, since taking an element out of the page to put it back elsewhere drops its focus.
 */
export function useRowMoves(order: string): {
  readonly ref: RefCallback<HTMLElement>;
  readonly before: () => void;
} {
  const listRef = useRef<HTMLElement | null>(null);
  const takenRef = useRef<Taken | null>(null);
  const ref = useCallback((list: HTMLElement | null) => {
    listRef.current = list;
  }, []);
  const before = useCallback(() => {
    const list = listRef.current;
    if (list === null) return;
    const active = list.ownerDocument.activeElement;
    const focused = active instanceof HTMLElement && list.contains(active) ? active : null;
    takenRef.current = {
      tops: rowTops(list),
      focused,
      keyboard: focused?.matches(":focus-visible") ?? false,
    };
  }, []);
  useLayoutEffect(() => {
    // `order` names the reorder this runs after; what was read before it is for this reorder only.
    const taken = takenRef.current;
    takenRef.current = null;
    const list = listRef.current;
    if (taken === null || list === null) return;
    // NOTE: before paint and before useFocusHandoff's observer, which would otherwise find the focus on the page.
    const page = list.ownerDocument;
    const active = page.activeElement;
    if (taken.focused?.isConnected === true && (active === null || active === page.body)) {
      taken.focused.focus({ preventScroll: !taken.keyboard });
    }
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const rows = rowElements(list);
    // A slide still under way ends first, so where each row stands now is read without it; it was read with it before,
    // so the row carries on from where it was on screen.
    for (const row of rows) {
      for (const animation of row.getAnimations()) {
        if (animation.id === MOVE_ID) animation.cancel();
      }
    }
    const shifts = rowShifts(taken.tops, rowTops(list));
    for (const row of rows) {
      const shift = shifts.get(row.getAttribute(ROW) ?? "");
      if (shift === undefined) continue;
      row.animate([{ transform: `translateY(${String(shift)}px)` }, { transform: "none" }], {
        duration: MOVE_MS,
        easing: SCALE.motion.ease,
        id: MOVE_ID,
      });
    }
  }, [order]);
  return { ref, before };
}
