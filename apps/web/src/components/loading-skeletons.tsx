// loading-skeletons.tsx: skeletons in the shape of what a screen or card is loading, in place of a line saying so, each
// a status whose words are for screen readers only (#1957).

// The shapes pulse as an image waiting to load does (`.loading-pulse` in globals.css): from a moment after they
// mount, so a read that answers at once never flashes them.
import type { CSSProperties, ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * One shape of a skeleton: an empty box pulsing in the muted surface colour.
 *
 * @param props - Its classes.
 * @param props.className - Its size, shape, and place.
 * @returns The box, hidden from screen readers.
 */
export function Bone({ className }: { readonly className?: string }) {
  return <span aria-hidden className={cn("loading-pulse block rounded-lg", className)} />;
}

export interface LoadingSkeletonProps {
  /** What's loading, in the screen's own words ("Loading the lists…"), said to screen readers only. */
  readonly label: string;
  /** The skeleton's layout. */
  readonly className?: string;
  readonly style?: CSSProperties;
  /** Its shapes. */
  readonly children: ReactNode;
}

/**
 * A status around skeleton shapes: screen readers hear the label once, as they heard the line it replaces, and nothing
 * of the shapes.
 */
export function LoadingSkeleton({ label, className, style, children }: LoadingSkeletonProps) {
  return (
    <div role="status" className={cn("flex flex-col gap-3", className)} style={style}>
      <span className="sr-only">{label}</span>
      {children}
    </div>
  );
}

/** The widths lines take in turn, so a skeleton of text reads as text rather than a column of bars. */
const LINE_WIDTHS = ["w-3/4", "w-1/2", "w-5/6", "w-2/3", "w-3/5"] as const;

/**
 * A line of text's skeleton, its width taken in turn from `LINE_WIDTHS`.
 *
 * @param props - Which line it is.
 * @param props.index - Its place, choosing its width.
 * @param props.className - More classes: its height, say.
 * @returns The line.
 */
function Line({ index, className }: { readonly index: number; readonly className?: string }) {
  return <Bone className={cn("h-4", LINE_WIDTHS[index % LINE_WIDTHS.length], className)} />;
}

/**
 * Lines of text, for a card's body.
 *
 * @param props - The label and how many lines.
 * @param props.label - What's loading.
 * @param props.lines - How many lines; 3 by default.
 * @returns The skeleton.
 */
export function LoadingLines({
  label,
  lines = 3,
}: {
  readonly label: string;
  readonly lines?: number;
}) {
  return (
    <LoadingSkeleton label={label} className="gap-2.5 py-1">
      {Array.from({ length: lines }, (_, index) => (
        <Line key={index} index={index} />
      ))}
    </LoadingSkeleton>
  );
}

/**
 * Rows of a list, each a line of text under an optional circle, for lists, to-dos, and the pages of rows under them.
 *
 * @param props - The label, how many rows, and whether each starts with a circle.
 * @param props.label - What's loading.
 * @param props.rows - How many rows; 5 by default.
 * @param props.circle - Each row starts with a check's or an avatar's circle.
 * @returns The skeleton.
 */
export function LoadingRows({
  label,
  rows = 5,
  circle = false,
}: {
  readonly label: string;
  readonly rows?: number;
  readonly circle?: boolean;
}) {
  return (
    <LoadingSkeleton label={label} className="gap-0 divide-y divide-border">
      {Array.from({ length: rows }, (_, index) => (
        <div key={index} className="flex items-center gap-3 py-3">
          {circle && <Bone className="size-6 shrink-0 rounded-full" />}
          <Line index={index} className="flex-none" />
        </div>
      ))}
    </LoadingSkeleton>
  );
}

/**
 * Cards in a grid, each a picture over two lines, for the recipe box.
 *
 * @param props - The label and how many cards.
 * @param props.label - What's loading.
 * @param props.cards - How many cards; 6 by default.
 * @returns The skeleton.
 */
export function LoadingCards({
  label,
  cards = 6,
}: {
  readonly label: string;
  readonly cards?: number;
}) {
  return (
    <LoadingSkeleton
      label={label}
      className="grid grid-cols-[repeat(auto-fill,minmax(14rem,1fr))] gap-4"
    >
      {Array.from({ length: cards }, (_, index) => (
        <div
          key={index}
          className="flex flex-col overflow-hidden rounded-card border border-border"
        >
          <Bone className="aspect-[4/3] w-full rounded-none" />
          <div className="flex flex-col gap-2 p-3.5">
            <Line index={index} />
            <Line index={index + 1} className="h-3" />
          </div>
        </div>
      ))}
    </LoadingSkeleton>
  );
}

/**
 * Square tiles in a grid, for the photo library.
 *
 * @param props - The label and how many tiles.
 * @param props.label - What's loading.
 * @param props.tiles - How many tiles; 12 by default.
 * @returns The skeleton.
 */
export function LoadingTiles({
  label,
  tiles = 12,
}: {
  readonly label: string;
  readonly tiles?: number;
}) {
  return (
    <LoadingSkeleton
      label={label}
      className="grid grid-cols-[repeat(auto-fill,minmax(9rem,1fr))] gap-2"
    >
      {Array.from({ length: tiles }, (_, index) => (
        <Bone key={index} className="aspect-square w-full rounded-xl" />
      ))}
    </LoadingSkeleton>
  );
}

/**
 * Columns side by side, each a heading over cards, for the lists board, the chores, and the rewards: as many as fit,
 * the rest cut off as a board's columns scroll.
 *
 * @param props - The label, how many columns, and how many cards in each.
 * @param props.label - What's loading.
 * @param props.columns - How many columns; 3 by default.
 * @param props.cards - How many cards in each; 4 by default.
 * @returns The skeleton.
 */
export function LoadingColumns({
  label,
  columns = 3,
  cards = 4,
}: {
  readonly label: string;
  readonly columns?: number;
  readonly cards?: number;
}) {
  return (
    <LoadingSkeleton label={label} className="flex-row gap-4 overflow-hidden">
      {Array.from({ length: columns }, (_, column) => (
        <div key={column} className="flex min-w-65 flex-1 basis-0 flex-col gap-2.5">
          <Bone className="h-14 rounded-card" />
          {Array.from({ length: cards - (column % 2) }, (__, card) => (
            <Bone key={card} className="h-16 rounded-xl" />
          ))}
        </div>
      ))}
    </LoadingSkeleton>
  );
}

/**
 * A grid of days, a heading over each column, for the calendar's and the meals' weeks.
 *
 * @param props - The label, how many columns, and how many rows of cells.
 * @param props.label - What's loading.
 * @param props.columns - How many day columns; 7 by default.
 * @param props.rows - How many rows of cells under the headings; 1 by default, a week's tall columns.
 * @returns The skeleton.
 */
export function LoadingDays({
  label,
  columns = 7,
  rows = 1,
}: {
  readonly label: string;
  readonly columns?: number;
  readonly rows?: number;
}) {
  return (
    <LoadingSkeleton
      label={label}
      className="grid min-h-0 flex-1 gap-2"
      style={{ gridTemplateColumns: `repeat(${String(columns)}, minmax(0, 1fr))` }}
    >
      {Array.from({ length: columns }, (_, index) => (
        <Bone key={`head-${String(index)}`} className="h-6" />
      ))}
      {Array.from({ length: columns * rows }, (_, index) => (
        <Bone key={index} className={cn("rounded-xl", rows === 1 ? "min-h-64" : "min-h-20")} />
      ))}
    </LoadingSkeleton>
  );
}

/** The heights panels take in turn, so a skeleton of cards reads as cards of their own sizes. */
const PANEL_HEIGHTS = ["h-56", "h-40", "h-64", "h-48", "h-36", "h-52"] as const;

/**
 * Cards of different heights in up to three columns, for Home before its layout is read.
 *
 * @param props - The label and how many panels.
 * @param props.label - What's loading.
 * @param props.panels - How many panels; 6 by default.
 * @returns The skeleton.
 */
export function LoadingPanels({
  label,
  panels = 6,
}: {
  readonly label: string;
  readonly panels?: number;
}) {
  return (
    <LoadingSkeleton label={label} className="grid items-start gap-4 md:grid-cols-2 lg:grid-cols-3">
      {Array.from({ length: panels }, (_, index) => (
        <Bone
          key={index}
          className={cn("w-full rounded-card", PANEL_HEIGHTS[index % PANEL_HEIGHTS.length])}
        />
      ))}
    </LoadingSkeleton>
  );
}
