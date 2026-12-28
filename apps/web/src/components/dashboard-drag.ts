// dashboard-drag.ts: a drag in Home's layout editor as a small state machine, pure: when one starts, what each move
// changes, and every way one ends, so a drag can never be left open.

// #1824 (docs/decisions/1797-dashboard-layout.md, "The editor's drags"). A drag left open, its pointer's release missed
// after a window lost the focus, a context menu, or a lost capture, made every later pass over a handle or a grip
// apply it again from the layout it began with: cards jumped from under the pointer and a switch just pressed was
// undone, so the editor looked as if nothing in it answered.

import type { DashboardCard, PlacedEntry } from "@app/shared";
import { cellsCrossed, moveTo, resizeTo, type GridMetrics } from "./dashboard-edit";

/** A drag under way. */
export interface Drag {
  readonly card: DashboardCard;
  readonly kind: "move" | "resize";
  /** The pointer that began it; another pointer's events never touch it. */
  readonly pointerId: number;
  /** Where the pointer began, in screen pixels. */
  readonly x: number;
  readonly y: number;
  /** The layout it began from: each step is worked out from it, so a card passed over goes back as it moves on. */
  readonly from: readonly PlacedEntry[];
  /** The cells crossed at the last step, so a move within the same cell changes nothing. */
  readonly crossed: { readonly columns: number; readonly rows: number };
}

/** What happens to a drag. */
export type DragEvent =
  | {
      readonly type: "down";
      readonly card: DashboardCard;
      readonly kind: Drag["kind"];
      readonly pointerId: number;
      /** The button pressed: only the main one (0) drags. */
      readonly button: number;
      readonly x: number;
      readonly y: number;
      readonly layout: readonly PlacedEntry[];
    }
  | {
      readonly type: "move";
      readonly pointerId: number;
      /** The buttons held: none means the release was missed, and the drag is over. */
      readonly buttons: number;
      readonly x: number;
      readonly y: number;
      readonly grid: GridMetrics;
    }
  /** The release, the browser taking the pointer over, the capture lost, or the window losing the focus. */
  | { readonly type: "up" | "cancel" | "lost"; readonly pointerId: number }
  | { readonly type: "blur" };

/** A step's outcome: the drag after it, a new layout when a cell was crossed, and the card whose drag ended. */
export interface DragStep {
  readonly drag: Drag | null;
  readonly layout?: PlacedEntry[];
  readonly ended?: DashboardCard;
}

/**
 * One step of a drag.
 *
 * - **down:** the main button starts a drag, unless one is already under way (a second finger is ignored).
 * - **move:** only the drag's own pointer moves it. A move with no button held means the release never came, so the
 *   drag ends there. A move gives a new layout only when the cells crossed differ from the last step's.
 * - **up, cancel, lost:** the drag's own pointer ends it; **blur** ends any drag.
 *
 * @param drag - The drag under way, or null.
 * @param event - What happened.
 * @returns The drag after it, any new layout, and the card whose drag ended.
 */
export function stepDrag(drag: Drag | null, event: DragEvent): DragStep {
  switch (event.type) {
    case "down": {
      if (drag !== null || event.button !== 0) return { drag };
      return {
        drag: {
          card: event.card,
          kind: event.kind,
          pointerId: event.pointerId,
          x: event.x,
          y: event.y,
          from: event.layout,
          crossed: { columns: 0, rows: 0 },
        },
      };
    }
    case "move": {
      if (drag?.pointerId !== event.pointerId) return { drag };
      if (event.buttons === 0) return { drag: null, ended: drag.card };
      const crossed = cellsCrossed(event.x - drag.x, event.y - drag.y, event.grid);
      if (crossed.columns === drag.crossed.columns && crossed.rows === drag.crossed.rows) {
        return { drag };
      }
      const start = drag.from.find((entry) => entry.card === drag.card);
      if (start === undefined) return { drag: null, ended: drag.card };
      return {
        drag: { ...drag, crossed },
        layout:
          drag.kind === "move"
            ? moveTo(drag.from, drag.card, start.column + crossed.columns, start.row + crossed.rows)
            : resizeTo(
                drag.from,
                drag.card,
                start.width + crossed.columns,
                start.height + crossed.rows,
              ),
      };
    }
    case "blur":
      return drag === null ? { drag } : { drag: null, ended: drag.card };
    default:
      if (drag?.pointerId !== event.pointerId) return { drag };
      return { drag: null, ended: drag.card };
  }
}
