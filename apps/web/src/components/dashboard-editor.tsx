// dashboard-editor.tsx: Home's cards on the grid as an editor: each card dragged by its handle and resized from its
// corner, snapping to the 12 columns while the others make room.

// Each is moved and resized from the keyboard too, and hidden or shown with a switch.
"use client";

import type { DashboardCard, PlacedEntry } from "@app/shared";
import { GripIcon, MoveDiagonal2Icon } from "lucide-react";
import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from "react";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";
import { stepDrag, type Drag, type DragEvent } from "./dashboard-drag";
import {
  isArrowKey,
  placeOf,
  placeWords,
  showOnGrid,
  stepCard,
  type GridMetrics,
} from "./dashboard-edit";
import { CardColumnsContext, CardRowsContext } from "./dashboard-grid";

export interface DashboardEditorProps {
  /** The cards being laid out, placed; a card this person can't have isn't among them. */
  readonly layout: readonly PlacedEntry[];
  /** Home's scale in percent, which the editor draws at as it changes. */
  readonly scale: number;
  /** What a card shows, as Home draws it. */
  readonly render: (card: DashboardCard) => ReactNode;
  /** A card's name, as Home titles it. */
  readonly nameOf: (card: DashboardCard) => string;
  readonly labels: {
    /** The grid's name: "Home's cards". */
    readonly grid: string;
    /** A card's handle: "Move or resize Agenda". */
    readonly handle: (name: string) => string;
    /** The switch: "Show Agenda". */
    readonly show: (name: string) => string;
    /** The hidden cards' list: "Hidden cards". */
    readonly hidden: string;
    /** A card's place in words: "Agenda, column 1, row 1, 6 wide, 4 tall". */
    readonly place: (values: {
      name: string;
      column: number;
      row: number;
      width: number;
      height: number;
    }) => string;
  };
  /** Called with the whole layout after each change, as a card moves too. */
  readonly onChange: (layout: PlacedEntry[]) => void;
  /**
   * Whose grid it draws: the app's, which shows from 48rem of its own width, or a display's, which always shows inside
   * a landscape wrapper, as Settings' previews are (#1801). The app's by default.
   */
  readonly grid?: "app" | "display";
}

/**
 * The editor (DASH-2, #1800). It draws the cards on Home's own grid (`.home-grid`, at the scale given), each with its
 * content shown but inert, under a handle at its top left, a switch at its top right, and a grip at its bottom right.
 *
 * - **The pointer:** the handle drags the card and the grip resizes it, to the nearest cell (`cellsCrossed`, which
 *   counts Home's zoom), the other cards making room as it goes (`moveTo`, `resizeTo`); each step is worked out from
 *   the layout the drag started from, so a card the drag passed over goes back when it moves on. A drag is
 *   `stepDrag`'s (#1824): it changes the layout only when a cell is crossed, and it always ends, on the release, the
 *   browser cancelling it, the capture lost, a move with no button held, the window losing the focus, or the editor
 *   closing. Nothing in it can be selected or dragged by the browser, and the controls sit above the card's content.
 * - **The keyboard:** the handle is a button; the arrow keys move the card a cell, and with Shift resize it
 *   (`stepCard`).
 * - **Words:** each change says the card's place and size in a polite live region.
 * - **Hiding:** a card's switch hides it into the list under the grid, whose switches show a card again at the first
 *   free place (`showOnGrid`); the focus goes to the hidden card's switch, or to a shown card's handle.
 *
 * @param props - See {@link DashboardEditorProps}.
 * @param props.layout - The cards being laid out, placed.
 * @param props.scale - Home's scale in percent.
 * @param props.render - What a card shows.
 * @param props.nameOf - A card's name.
 * @param props.labels - The editor's words.
 * @param props.onChange - Called with the whole layout after each change.
 * @param props.grid - Whose grid it draws.
 */
export function DashboardEditor({
  layout,
  scale,
  render,
  nameOf,
  labels,
  onChange,
  grid = "app",
}: DashboardEditorProps) {
  const gridRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<Drag | null>(null);
  // The element holding the drag's pointer capture, released as the drag ends.
  const captureRef = useRef<HTMLElement | null>(null);
  // The drag's latest layout, which its end says in words.
  const lastRef = useRef<readonly PlacedEntry[]>([]);
  const [said, setSaid] = useState("");
  const [dragging, setDragging] = useState<DashboardCard | null>(null);
  const say = (next: readonly PlacedEntry[], card: DashboardCard) => {
    const entry = next.find((each) => each.card === card);
    if (entry !== undefined) setSaid(placeWords(nameOf(card), placeOf(entry), labels.place));
  };
  const focusLater = (id: string) => {
    // NOTE: after React has drawn the control's new place, which the hide or show just made.
    requestAnimationFrame(() => {
      document.getElementById(id)?.focus();
    });
  };
  // The grid as drawn, for turning the pointer's travel into cells.
  const metrics = (): GridMetrics | null => {
    const cells = gridRef.current;
    if (cells === null) return null;
    const style = getComputedStyle(cells);
    const drawn = cells.getBoundingClientRect().width;
    // The zoom it's drawn at: its width on screen over its own CSS width, which counts Home's scale and any zoom around
    // it, such as a display's preview in Settings (#1801).
    const own = Number.parseFloat(style.width);
    return {
      width: drawn,
      gap: Number.parseFloat(style.columnGap) || 0,
      row: Number.parseFloat(style.gridAutoRows) || 0,
      zoom: own > 0 ? drawn / own : scale / 100,
    };
  };
  const release = () => {
    const element = captureRef.current;
    const drag = dragRef.current;
    captureRef.current = null;
    if (element !== null && drag !== null && element.hasPointerCapture(drag.pointerId)) {
      element.releasePointerCapture(drag.pointerId);
    }
  };
  // Every pointer event, and the window's, goes through the one state machine.
  const apply = (event: DragEvent) => {
    const before = dragRef.current;
    const next = stepDrag(before, event);
    if (next.layout !== undefined) {
      lastRef.current = next.layout;
      onChange(next.layout);
    }
    if (next.ended !== undefined) release();
    dragRef.current = next.drag;
    if (before === null && next.drag !== null) {
      lastRef.current = next.drag.from;
      setDragging(next.drag.card);
    }
    if (next.ended !== undefined) {
      setDragging(null);
      say(lastRef.current, next.ended);
    }
  };
  const begin = (event: PointerEvent<HTMLElement>, card: DashboardCard, kind: Drag["kind"]) => {
    if (dragRef.current !== null || event.button !== 0) return;
    const element = event.currentTarget;
    apply({
      type: "down",
      card,
      kind,
      pointerId: event.pointerId,
      button: event.button,
      x: event.clientX,
      y: event.clientY,
      layout,
    });
    try {
      element.setPointerCapture(event.pointerId);
      captureRef.current = element;
    } catch {
      // NOTE: a pointer the browser no longer counts as down can't be captured; the window's release ends the drag.
    }
  };
  const follow = (event: PointerEvent<HTMLElement>) => {
    const drawn = metrics();
    if (drawn === null) return;
    apply({
      type: "move",
      pointerId: event.pointerId,
      buttons: event.buttons,
      x: event.clientX,
      y: event.clientY,
      grid: drawn,
    });
  };
  const pointerEnd = (type: "up" | "cancel" | "lost") => (event: PointerEvent<HTMLElement>) => {
    apply({ type, pointerId: event.pointerId });
  };
  // While a drag is under way, the window's release and losing the focus end it too: a release outside the capture,
  // after a context menu, or with the window in the background never reaches the handle. Closing the editor ends it.
  const applyRef = useRef(apply);
  useEffect(() => {
    applyRef.current = apply;
  });
  useEffect(() => {
    if (dragging === null) return undefined;
    const up = (event: globalThis.PointerEvent) => {
      applyRef.current({
        type: event.type === "pointerup" ? "up" : "cancel",
        pointerId: event.pointerId,
      });
    };
    const blur = () => {
      applyRef.current({ type: "blur" });
    };
    const hidden = () => {
      if (document.visibilityState === "hidden") blur();
    };
    window.addEventListener("pointerup", up, true);
    window.addEventListener("pointercancel", up, true);
    window.addEventListener("blur", blur);
    document.addEventListener("visibilitychange", hidden);
    return () => {
      window.removeEventListener("pointerup", up, true);
      window.removeEventListener("pointercancel", up, true);
      window.removeEventListener("blur", blur);
      document.removeEventListener("visibilitychange", hidden);
    };
  }, [dragging]);
  // No native drag of anything in the grid, which would take the pointer from a drag under way; and closing the editor
  // ends a drag, releasing its capture.
  useEffect(() => {
    const cells = gridRef.current;
    const noDrag = (event: globalThis.DragEvent) => {
      event.preventDefault();
    };
    cells?.addEventListener("dragstart", noDrag);
    return () => {
      cells?.removeEventListener("dragstart", noDrag);
      applyRef.current({ type: "blur" });
    };
  }, []);
  const step = (event: KeyboardEvent<HTMLButtonElement>, card: DashboardCard) => {
    if (!isArrowKey(event.key)) return;
    event.preventDefault();
    const next = stepCard(layout, card, event.key, event.shiftKey);
    onChange(next);
    say(next, card);
  };
  // NOTE: in the layout's own order, never re-sorted as cards move: the grid places each cell by its column and row,
  // and moving the node of the handle that has the focus, as a re-sort would on each arrow, can drop the focus.
  const shown = layout
    .filter((entry) => entry.visible)
    .map((entry) => ({ entry, place: placeOf(entry) }));
  const hidden = layout.filter((entry) => !entry.visible);
  return (
    // Nothing selects while editing, and a touch here is never taken as pull to refresh (`data-no-pull`).
    <div data-no-pull className="flex flex-col gap-4 select-none">
      <div
        className="home-grid"
        data-grid={grid}
        style={{ "--home-scale": scale / 100 } as CSSProperties}
      >
        <div ref={gridRef} role="group" aria-label={labels.grid} className="home-cards">
          {shown.map(({ entry, place }) => {
            const name = nameOf(entry.card);
            return (
              <div
                key={entry.card}
                className={cn(
                  // Each cell is a stacking context of its own, so its controls sit above whatever its content
                  // positions, a slideshow or a chart's tooltip included.
                  "home-cell relative isolate min-w-0 rounded-card",
                  dragging === entry.card
                    ? "z-10 ring-2 ring-ring"
                    : "ring-1 ring-border ring-offset-2",
                )}
                style={
                  {
                    "--home-column": place.column,
                    "--home-row": place.row,
                    "--home-width": place.width,
                    "--home-height": place.height,
                  } as CSSProperties
                }
              >
                {/* What the card shows, as Home draws it, but inert: nothing in it can be pressed or focused while
                    it's being laid out. It lays out as the card itself (`contents`), which fills the cell. */}
                <div inert className="contents">
                  <CardColumnsContext value={place.width}>
                    <CardRowsContext value={place.height}>{render(entry.card)}</CardRowsContext>
                  </CardColumnsContext>
                </div>
                <button
                  id={`home-handle-${entry.card}`}
                  type="button"
                  aria-label={labels.handle(name)}
                  draggable={false}
                  className="absolute top-2 left-2 z-20 flex size-9 cursor-grab touch-none items-center justify-center rounded-pill border border-border bg-surface shadow-sm outline-none focus-visible:ring-2 focus-visible:ring-ring active:cursor-grabbing"
                  onPointerDown={(event) => {
                    begin(event, entry.card, "move");
                  }}
                  onPointerMove={follow}
                  onPointerUp={pointerEnd("up")}
                  onPointerCancel={pointerEnd("cancel")}
                  onLostPointerCapture={pointerEnd("lost")}
                  onKeyDown={(event) => {
                    step(event, entry.card);
                  }}
                >
                  <GripIcon aria-hidden className="size-4" />
                </button>
                <span className="absolute top-2 right-2 z-20 flex items-center rounded-pill border border-border bg-surface px-1.5 py-1 shadow-sm">
                  <Switch
                    aria-label={labels.show(name)}
                    checked
                    onCheckedChange={() => {
                      onChange(showOnGrid(layout, entry.card, false));
                      focusLater(`home-show-${entry.card}`);
                    }}
                  />
                </span>
                {/* The grip is the pointer's; the keyboard resizes from the handle with Shift and the arrows. */}
                <span
                  aria-hidden
                  draggable={false}
                  className="absolute right-1 bottom-1 z-20 flex size-8 cursor-nwse-resize touch-none items-center justify-center rounded-pill border border-border bg-surface text-text-muted shadow-sm"
                  onPointerDown={(event) => {
                    begin(event, entry.card, "resize");
                  }}
                  onPointerMove={follow}
                  onPointerUp={pointerEnd("up")}
                  onPointerCancel={pointerEnd("cancel")}
                  onLostPointerCapture={pointerEnd("lost")}
                >
                  <MoveDiagonal2Icon className="size-4" />
                </span>
              </div>
            );
          })}
        </div>
      </div>
      {hidden.length > 0 && (
        <section aria-label={labels.hidden} className="flex flex-col gap-2">
          <h2 className="text-title">{labels.hidden}</h2>
          <ul className="flex flex-wrap gap-2">
            {hidden.map((entry) => {
              const name = nameOf(entry.card);
              return (
                <li
                  key={entry.card}
                  className="flex items-center gap-2 rounded-pill border border-border bg-surface py-1.5 pr-1.5 pl-3"
                >
                  <span className="text-body font-semibold text-text-muted">{name}</span>
                  <Switch
                    id={`home-show-${entry.card}`}
                    aria-label={labels.show(name)}
                    checked={false}
                    onCheckedChange={() => {
                      const next = showOnGrid(layout, entry.card, true);
                      onChange(next);
                      say(next, entry.card);
                      focusLater(`home-handle-${entry.card}`);
                    }}
                  />
                </li>
              );
            })}
          </ul>
        </section>
      )}
      {/* A plain polite region rather than a status, so a form holding the editor keeps its own status alone. */}
      <p aria-live="polite" className="sr-only">
        {said}
      </p>
    </div>
  );
}
