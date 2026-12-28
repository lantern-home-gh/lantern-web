// use-row-drag.ts: dragging list rows by their handles, in-house on pointer events, the same for a mouse, a pen, and a
// finger.

// A press becomes a drag after DRAG_THRESHOLD pixels, the pointer is captured so the drag outlives leaving the handle,
// and the drop asks for the row's place among its run's other rows (docs/decisions/231-reorder.md).
"use client";

import { useRef, useState, type PointerEvent } from "react";
import { DRAG_THRESHOLD, dropIndex } from "./reorder";

/** A drag under way, as the screen draws it. */
export interface RowDrag {
  readonly id: string;
  /** How far the row has moved from its place, in pixels. */
  readonly dy: number;
  /** Its place among the run's other rows, were it dropped now. */
  readonly target: number;
}

/** Called when a drag ends over a place: the row, its run, and the place among the run's other rows. */
export type RowDrop = (id: string, run: readonly string[], index: number) => void;

interface Session {
  readonly id: string;
  readonly run: readonly string[];
  readonly startY: number;
  readonly middles: readonly number[];
  readonly onDrop: RowDrop;
  dragging: boolean;
}

/**
 * Row dragging for a screen. Rows are found by their `data-item-id`.
 *
 * @returns The drag under way, if any, and `handle(id, run, onDrop)`, the pointer handlers for a row's handle.
 */
export function useRowDrag() {
  const [drag, setDrag] = useState<RowDrag | null>(null);
  const session = useRef<Session | null>(null);

  const end = (event: PointerEvent<HTMLElement>, drop: boolean) => {
    const { current } = session;
    session.current = null;
    setDrag(null);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    if (drop && current?.dragging === true) {
      current.onDrop(current.id, current.run, dropIndex(current.middles, event.clientY));
    }
  };

  const handle = (id: string, run: readonly string[], onDrop: RowDrop) => ({
    onPointerDown: (event: PointerEvent<HTMLElement>) => {
      if (!event.isPrimary || event.button !== 0) return;
      // Measured once: the other rows stay put while one is dragged, which only floats over them.
      const middles = run
        .filter((other) => other !== id)
        .flatMap((other) => {
          const box = document.querySelector(`[data-item-id="${other}"]`)?.getBoundingClientRect();
          return box === undefined ? [] : [box.top + box.height / 2];
        });
      session.current = { id, run, startY: event.clientY, middles, onDrop, dragging: false };
      event.currentTarget.setPointerCapture(event.pointerId);
    },
    onPointerMove: (event: PointerEvent<HTMLElement>) => {
      const { current } = session;
      if (current === null) return;
      const dy = event.clientY - current.startY;
      if (!current.dragging && Math.abs(dy) < DRAG_THRESHOLD) return;
      current.dragging = true;
      setDrag({ id: current.id, dy, target: dropIndex(current.middles, event.clientY) });
    },
    onPointerUp: (event: PointerEvent<HTMLElement>) => {
      end(event, true);
    },
    onPointerCancel: (event: PointerEvent<HTMLElement>) => {
      end(event, false);
    },
  });

  return { drag, handle };
}
